**Version:** 0.2 | **Status:** Proposed architecture | **Release:** Course MVP (MERN)

The Assigned course implementation uses a modular MERN monolith with a React client, Express REST API, Node.js runtime and MongoDB. The design prioritizes secure workspace isolation, simple deployment and traceability to the stack-independent SRS. This is an implementation-specific design, not a permanent architectural constraint on Assigned. A Rust or other implementation may be considered after the course, without changing the PRD or SRS solely to accommodate a technology change.

# 1. Architecture and technology

```mermaid
flowchart TD
 U[Browser] --> R[React and TypeScript]
 R -->|HTTPS REST| E[Express API on Node.js]
 E --> A[Authentication and authorization]
 A --> S[Workspace domain services]
 S --> M[(MongoDB replica set)]
```

Use React + TypeScript, Express + TypeScript, Mongoose, Zod for boundary validation, TanStack Query for server state and Tailwind CSS for styling. React Flow is optional for FR13. Use Vitest and Supertest for testing. Keep one deployable API rather than microservices. Serve client and API under one origin where possible to simplify cookies and CSRF. Versions and hosting provider are to be selected at setup.

# 2. Repository and modules

```text
assigned/
  apps/
    web/src/
      app/ features/ components/ lib/
    api/src/
      modules/
        auth/ workspaces/ resources/
        collections/ tags/ annotations/ relationships/
      middleware/ config/ db/ shared/
  packages/contracts/
  docs/
    00-ideation.md
    01-prd.md
    02-srs.md
    03-tdd.md
  tests/
  .env.example
  README.md
```

Within each API module use route, controller, service, model/repository and validation files as needed. Controllers translate HTTP; services own business rules; repositories query MongoDB. Avoid unnecessary abstractions. Shared contracts contain API DTO types and validation schemas, never database secrets or server-only logic. Publish the API contract in language-neutral OpenAPI and JSON Schema form; TypeScript types are implementation conveniences. Treat public identifiers as opaque strings, and keep MongoDB ObjectId and Mongoose models behind the service boundary.

# 3. Data model

| Collection | Main fields | Indexes |
| - | - | - |
| users | \_id, emailNormalized, passwordHash, displayName, timestamps | unique emailNormalized |
| sessions | \_id, userId, tokenHash, expiresAt | unique tokenHash; TTL expiresAt |
| workspaces | \_id, name, ownerId, revision, timestamps | ownerId |
| memberships | workspaceId, userId, role, timestamps | unique workspaceId+userId; userId |
| resources | workspaceId, type, title, description, url, metadata, noteBody, collectionId, tagIds, createdBy, timestamps | workspaceId+updatedAt+\_id; workspaceId+type; workspaceId+collectionId; workspaceId+tagIds; text index |
| collections | workspaceId, name, nameNormalized | unique workspaceId+nameNormalized |
| tags | workspaceId, name, nameNormalized | unique workspaceId+nameNormalized |
| annotations | workspaceId, resourceId, authorId, body, timestamps | workspaceId+resourceId+createdAt |
| relationships | workspaceId, sourceId, targetId, type, createdBy, timestamps | unique workspaceId+sourceId+targetId+type; workspaceId+targetId |

Every workspace-owned document has workspaceId. Store bounded type-specific metadata embedded in resources; keep shared entities and edges referenced. Membership role is owner/editor/viewer; workspace ownerId and owner membership are established atomically. Store object IDs as ObjectId and times in UTC.

# 4. Data relationships

```mermaid
erDiagram
 USERS ||--o{ MEMBERSHIPS : holds
 WORKSPACES ||--o{ MEMBERSHIPS : grants
 WORKSPACES ||--o{ RESOURCES : contains
 WORKSPACES ||--o{ COLLECTIONS : defines
 WORKSPACES ||--o{ TAGS : defines
 COLLECTIONS o|--o{ RESOURCES : groups
 TAGS }o--o{ RESOURCES : classifies
 RESOURCES ||--o{ ANNOTATIONS : has
 RESOURCES ||--o{ RELATIONSHIPS : source
 RESOURCES ||--o{ RELATIONSHIPS : target
```

This is a conceptual model of MongoDB references, not a relational schema. All resource references are checked inside the same workspace. Do not embed unbounded annotations or edges.

# 5. API contracts

Prefix all routes with `/api/v1`. In the table, W = `/workspaces/:wid` and R = W + `/resources/:rid`. All W and R routes require membership; writes require the SRS role. Use JSON bodies, camelCase DTOs and status 201 for creation, 200 for reads/updates, 204 for deletion.

| Method | Path | Purpose |
| - | - | - |
| POST | /auth/register | Create account |
| POST | /auth/login | Create session |
| POST | /auth/logout | Revoke session |
| GET | /auth/me | Current account |
| GET, POST | /workspaces | List/create workspaces |
| GET, PATCH, DELETE | W | Read/update/delete workspace |
| GET, POST | W/members | List/add registered members |
| PATCH, DELETE | W/members/\:userId | Change role/remove |
| GET, POST | W/resources | Search/list/create resources |
| GET, PATCH, DELETE | R | Read/update/delete resource |
| GET, POST | W/collections; W/tags | List/create classifications |
| PATCH, DELETE | W/collections/\:id; W/tags/\:id | Rename/delete classifications |
| GET, POST | R/annotations | List/create annotations |
| PATCH, DELETE | R/annotations/\:id | Update/delete annotation |
| GET, POST | W/relationships | List/create edges |
| DELETE | W/relationships/\:id | Delete edge |
| GET | W/graph | Optional bounded graph read |

## Example payloads

```json
{
  "type": "journal",
  "title": "Example research paper",
  "description": "Evidence for our research question",
  "metadata": {"authors": ["Example Author"], "year": 2025},
  "tagIds": []
}
```

Relationship creation accepts sourceId, targetId and type. List endpoint accepts `q`, `type`, `collectionId`, `tagId`, `page` and `limit` (default 20, maximum 100), returning `items`, `page`, `limit`, `total`. Sort by updatedAt descending then \_id descending. Error response: `{"error":{"code":"VALIDATION_ERROR","message":"Invalid input","details":[]}}`. Use 400 for validation, 401 for unauthenticated, 403 for insufficient role, 404 for inaccessible/missing entity, 409 for duplicates, 429 for rate limits.

# 6. Authentication and authorization

Use random opaque session tokens (rather than JWT for the MVP) to simplify revocation. Generate 32 random bytes using Node crypto, store only a SHA-256 token hash in MongoDB, and set the raw token in an HttpOnly, Secure production cookie with SameSite=Lax. Use 7-day expiry as a proposed initial policy; explicitly check expiry even before TTL cleanup. Rotate on login, revoke on logout. Hash passwords using Argon2id with tuned parameters; accept 12–128 characters. Rate-limit login/register and use generic login errors. Check Origin for state-changing requests and require a session-bound CSRF token for authenticated mutations. Reject untrusted origins. Keep CORS closed by default.

Every workspace operation queries membership for the authenticated user on each request, then authorizes role and scopes the entity query by workspaceId. Validate nested resource references and annotation authorship. Avoid exposing membership or email enumeration to nonowners; invitation by registered email is owner-only. Render user content as text, never raw HTML; restrict URLs to HTTP(S). No outbound URL fetches in MVP.

# 7. Integrity and concurrency

Use MongoDB transactions on a replica set for workspace creation, workspace deletion, resource deletion and classification deletion with unassignment. Unique indexes enforce membership, classification and edge uniqueness under concurrent requests. To prevent an insert racing a parent deletion or access revocation, serialize workspace mutations with a transactional update of a workspace `revision` field before rechecking membership and referenced entities; retry transient transaction conflicts with bounded attempts. All workspace writes follow this rule. Keep the MVP workspace size bounded (proposed 5,000 resources) and test deletion at expected scale. If a transaction fails, roll back and return a retryable error; do not silently leave partial state. Workspace-wide serialization is an intentional simplicity/throughput tradeoff.

# 8. Search and graph

Use a MongoDB text index for title and description, scoped with workspaceId as the leading equality field; resolve matching tag names within the workspace and combine matching tagged resources with text-search results, deduplicating IDs before sorting/pagination. Implement explicit query limits and benchmark; MongoDB text search is token-based rather than arbitrary substring matching. Tag name search can use normalized exact or prefix matching with escaped input. No Atlas Search dependency in MVP. Graph query returns nodes and edges from one workspace, bounded to 100 nodes with a visible truncation indicator; relationship list is always available. Render directed edges and labels in React Flow if FR13 is implemented.

# 9. Frontend design

Routes: `/login`, `/register`, `/workspaces`, `/w/:wid/library`, `/w/:wid/resources/:rid`, `/w/:wid/members`, `/w/:wid/graph`. Use TanStack Query keys scoped by user/workspace and clear cache on logout or account change. Centralize API error handling; hide unauthorized controls for usability, but enforce permission on API. Invalidate related queries after mutations. Use accessible forms and confirmation dialogs for destructive actions. Graph page has a tabular fallback.

# 10. Testing and traceability

| Test group | SRS coverage | Approach |
| - | - | - |
| Auth/session | FR01–02, NFR02 | Unit + API integration |
| Workspace roles | FR03–05, NFR01 | Owner/editor/viewer/nonmember matrix |
| Library | FR06–07, FR10–11 | Validation, search, pagination, isolation |
| Knowledge links | FR08–09, FR12 | Author rules, invalid links, cascade/race tests |
| Graph (optional) | FR13 | UI interaction and bounded data |
| Quality | NFR03–08 | Index checks, load test, keyboard walkthrough, log review |

Use an isolated MongoDB replica-set test database. Add end-to-end smoke test: create two accounts, share workspace, create resources, annotate and link, search, remove membership, verify denial. Run lint, typecheck and tests in CI before merging.

# 11. Deployment and operations

Use a Node-compatible host, static React assets (or same-origin serving via Express), and managed or self-hosted MongoDB replica set. Configure HTTPS, `MONGODB_URI`, `APP_ORIGIN`, `NODE_ENV`, and `PORT` through server environment; never commit credentials. Provide `.env.example`, seed script, health endpoint, structured logs with request IDs, and setup instructions. Back up database according to host capabilities and verify restore before storing important research. Use demo accounts/data only with consent. Hosting cost and platform remain open.

# 12. Decisions and constraints

- Modular monolith rather than microservices: easier for course team to deploy and test.

- Opaque server-side sessions rather than JWT: immediate revocation and fewer token lifecycle concerns.

- Manual entry rather than remote metadata fetching: no API dependency or SSRF exposure from server-side fetching.

- MongoDB references rather than graph database: satisfies MERN requirement; supports bounded one-hop relationships.

- No real-time collaboration, PDF upload or AI in MVP.

Confirm the MERN library versions, session policy, search performance targets, hosting, team assignments and release permissions before implementation. Future stack evaluation is deferred until after the course.

# 13. Open-source readiness and future implementations

Keep the current MERN implementation independently runnable and eligible for public release once the PRD/SRS open-source release gates are met. Document local MongoDB replica-set setup, environment variables, seed data, API contracts, test commands, backup and restore, and contribution workflow. A containerized local setup is a proposed convenience, not an additional course requirement. Do not publish secrets, private research content or unlicensed assets. Select a license with the rights holders and review dependencies before publication.

## Implementation portability

- Keep product rules in domain services and translate database-specific models at the repository/API boundary; do not expose database internals in public DTOs.

- Maintain language-neutral API contracts and behavior-driven acceptance scenarios mapped to the SRS. MERN-specific unit and integration tests remain in the course repository.

- Use versioned API contracts and document behavioral compatibility when changing implementations. Do not create speculative adapters or a second backend during the course.

- If a Rust backend or alternative storage engine is later justified, author a separate implementation TDD, compare costs and benefits, define data migration and rollback, and rerun equivalent behavioral and authorization tests before replacement. Retain the MERN TDD as the record of the course implementation.

The MERN stack is mandatory for the college deliverable only. Open-source publication and technology migration are independent decisions; neither requires the other.
