**Version:** 0.2 | **Status:** Draft for team review | **Release:** MVP

This specification defines Assigned's externally observable behavior and acceptance criteria independently of language, framework, database and deployment provider. The initial implementation is governed by the separate MERN TDD. Requirements are traceable to PRD capability IDs. MUST is required for the MVP; SHOULD is conditional.

# 1. Actors and permissions

| Operation | Owner | Editor | Viewer |
| --- | --- | --- | --- |
| Read workspace and resources | Yes | Yes | Yes |
| Create/edit/delete resources, tags, collections and links | Yes | Yes | No |
| Create annotations | Yes | Yes | No |
| Edit/delete own annotations | Yes | Yes | No |
| Moderate any annotation | Yes | No | No |
| Manage members or roles | Yes | No | No |
| Delete workspace | Yes | No | No |

A user can own multiple workspaces and hold different roles in each. Each workspace has exactly one owner; ownership transfer is deferred. Nonmembers have no access. Personal workspaces are ordinary private workspaces with one member.

# 2. Functional requirements

| ID | PRD | Requirement | Acceptance check |
| --- | --- | --- | --- |
| FR01 | P01 | Register with unique normalized email and valid password | Duplicate email rejected; password never returned |
| FR02 | P01 | Sign in and sign out using an authenticated session | Valid credentials create session; logout invalidates it |
| FR03 | P02 | Create and list accessible workspaces | Creator is owner; unrelated workspaces absent |
| FR04 | P02 | Owner adds/removes registered users and sets editor/viewer roles | Duplicate membership rejected; removal denies subsequent access |
| FR05 | P02 | Owner renames or deletes workspace | Nonowner denied; confirmed deletion removes workspace data |
| FR06 | P03 | Create/read/update/delete typed resources | Required fields validated; changes persist |
| FR07 | P04 | Create/rename/delete collections and tags; assign to resources | Cross-workspace IDs rejected; deleted classifications unassigned |
| FR08 | P05 | Add/read/update/delete plain-text annotations | Only author with edit permission or owner can edit/delete |
| FR09 | P06 | Create/read/delete directed typed resource relationships | Reject self-links, duplicate triples and cross-workspace endpoints |
| FR10 | P07 | Search resources by title, description and tag name; filter by type/collection/tag | Relevant matching records returned only within workspace |
| FR11 | P07 | Paginate and sort library results | Stable order, bounded page size and deterministic tie-break |
| FR12 | P03/P05/P06 | Delete resource with dependent annotations and relationships | No dangling links or notes remain |
| FR13 | P08 | SHOULD visualize resource nodes and labeled edges | Selecting node opens resource detail; list remains available |

# 3. Resource rules and validation

| Field | Rule |
| --- | --- |
| Type | `website`, `journal`, `dataset`, `note` |
| Title | Required, trimmed, 1–200 characters |
| Description | Optional plain text, max 2,000 characters |
| URL | Required for website/dataset; optional for journal; absent for note; HTTP(S) only |
| Metadata | Optional type-specific fields; allowlisted |
| Note body | Required for note; max 10,000 characters |
| Collection | Optional, one per resource, same workspace |
| Tags | Zero to 20 unique tags from same workspace |

Journal metadata may include authors, publication year, journal name and DOI. Dataset metadata may include provider and format. Website metadata may include author and publisher. Annotations are plain text, 1–5,000 characters. Relationship type is `supports`, `contradicts`, `references` or `related_to`; edges are directed, including related_to in the MVP. Both directions exist only when explicitly created.

# 4. Key use cases

## UC01 Create and share a workspace

Precondition: user is signed in. User creates a workspace, adds another registered account by email and sets role. The invited account sees the workspace on its next load. Invalid or existing membership produces a clear error. Only owners can modify access; owner cannot remove or demote self.

## UC02 Collect and connect evidence

Precondition: owner or editor. User creates resources A and B, assigns tags, annotates A and creates a relationship A supports B. The system displays the relationship in A's outgoing and B's incoming links. Invalid relationship endpoints are rejected without creating an edge.

## UC03 Retrieve evidence

Precondition: workspace membership. User enters a search query and optionally selects filters. Results are paginated; empty matches show an empty state. Clearing search resets the results. A viewer can follow links but cannot change resources.

## UC04 Remove access or resources

Owner removes an editor or deletes the workspace. An editor or owner may delete a resource after confirmation. Removed members lose access on the next request; resource deletion removes all connected links and annotations.

# 5. Non-functional requirements

| ID | Category | Proposed acceptance target |
| --- | --- | --- |
| NFR01 | Security | All protected operations authenticate and enforce membership and role at the trusted service boundary |
| NFR02 | Security | Passwords are securely hashed; encrypted transport for remote access, secure session handling, protection against request forgery where applicable, and rate-limited authentication |
| NFR03 | Data integrity | Unique email/membership/tag/collection names as scoped; no cross-workspace relationships |
| NFR04 | Performance | In staging with 1,000 resources in a workspace, p95 library/search API latency under 500 ms for 10 concurrent test users (excluding network latency) |
| NFR05 | Usability | Core workflows keyboard accessible, labeled inputs, clear loading/empty/error states |
| NFR06 | Maintainability | Modules separated by responsibility; documented API and repeatable local setup |
| NFR07 | Reliability | Failed validation or authorization does not mutate data; destructive operations and dependent data changes are atomic |
| NFR08 | Privacy | No public workspaces in MVP; no passwords, tokens or private note content in logs |

Performance targets are proposed and must be measured in a documented environment, not treated as achieved results.

# 6. Error and acceptance conventions

Return consistent messages for invalid input, authentication failure, forbidden actions, missing resources and duplicates. Do not expose stack traces. A request for a resource outside the caller's accessible workspace returns 404; a known workspace member lacking write permission receives 403. Tests cover positive and negative paths, including ID tampering and revoked access.

# 7. Scope and open decisions

No upload, scraping, email delivery, AI, payment, public sharing or real-time synchronization is required. Graph visualization is optional; typed relationship CRUD is not. Confirm performance thresholds, role rules, data retention and assignment rubric before treating this specification as baselined. Language, storage engine, authentication mechanisms and hosting choices belong in implementation-specific TDDs, provided these security and behavioral requirements remain satisfied.

# 8. Open-source release requirements

These requirements are conditional on a public-source release; the existing course MVP requirements remain intact. Acceptance must not depend on MERN-specific internals.

| ID | PRD | Requirement and acceptance |
| --- | --- | --- |
| OS-NFR01 | OS-P01 | Fresh local deployment from documented prerequisites, configuration and seed data works without mandatory paid external services |
| OS-NFR02 | OS-P02 | Setup, test commands, public interface specification, contributor workflow and private vulnerability-reporting instructions are available in the repository |
| OS-NFR03 | OS-P03 | Documented rights-holder approval, selected open-source license, required notices and dependency/asset review are completed; secret scan and sample-data review pass |
| OS-NFR04 | OS-P04 | Acceptance scenarios cover FR01–FR12 and FR13 when implemented; expected observable outputs, permissions, validation and integrity rules are documented without relying on database-specific identifiers or library APIs |
| OS-NFR05 | OS-P01/OS-P04 | Documented configuration, data backup/restore and upgrade procedure for the released implementation; test recovery on sample data |

A future portable export/import feature is not mandatory for this MVP. If a replacement implementation is developed, its migration plan must address data preservation, identifier mapping, relationships, access rules and rollback before it replaces a deployed system. A new technology does not justify weakening the acceptance criteria.