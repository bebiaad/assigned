**Version:** 0.2 | **Status:** Draft for team review | **Release:** MVP

Assigned enables students and small teams to maintain a private research library, preserve source context and map connections between evidence. This PRD defines product outcomes, scope and acceptance priorities independently of programming language, database, framework or hosting provider. The course deliverable uses MERN; a later open-source implementation may use another stack.

# 1. Goals and non-goals

- G1: Centralize research references in a shared workspace.

- G2: Make resources discoverable through search and organization.

- G3: Preserve context and evidence relationships.

- G4: Provide secure collaboration without relying on external services.

- G5: Deliver a deployable, independently usable application that can evolve through community contributions.

Non-goals: full document editing, file hosting, AI-generated conclusions, automated citation formatting, live simultaneous editing, public sharing and external integrations.

# 2. Personas and journeys

| Persona | Need | Success |
| --- | --- | --- |
| Student researcher | Collect and revisit sources | Finds relevant sources quickly |
| Team member | Share and annotate references | Contributions are visible to authorized members |
| Workspace owner | Manage team access | Can grant or revoke access safely |
| Reviewer | Understand evidence connections | Can follow labeled links between resources |

# 3. MVP requirements

| ID | Capability | Priority | Acceptance outcome |
| --- | --- | --- | --- |
| P01 | Account and session | Must | Register, sign in and sign out |
| P02 | Workspaces and access | Must | Create private workspace; owner adds registered members and assigns roles |
| P03 | Resource library | Must | Create, view, edit and delete typed resources |
| P04 | Organization | Must | Assign collection and tags; filter library |
| P05 | Annotations | Must | Add, read, edit and delete permitted notes |
| P06 | Evidence links | Must | Create and remove typed relationships within one workspace |
| P07 | Retrieval | Must | Search title, description and tags; paginate results |
| P08 | Graph view | Should | Inspect resource nodes and labeled edges |
| P09 | Activity history | Could | Show recent changes by workspace members |
| P10 | Metadata extraction | Won't (MVP) | Deferred; manual entry remains supported |

# 4. User experience

Core screens: sign in/register, workspace list, workspace settings/members, library with search and filters, resource detail with annotations and links, resource form, graph view (if time permits). Desktop-first layout with responsive library and forms. Design empty, loading, error and access-denied states.

# 5. Business rules

Each workspace is private. Owners manage members; editors manage shared resources; viewers read only. Owners and editors may create annotations; editors may modify or delete their own annotations, while owners may moderate all. Only owners can delete workspaces. Resources and relationships cannot cross workspace boundaries. Deleting a resource removes its annotations and connected relationships. The graph is an aid to research, not a claim that relationships are verified facts.

# 6. Success and release criteria

Proposed targets, to validate during a pilot:

- At least two registered users can collaborate in one workspace and remain isolated from another workspace.

- A user can add a source, tag it, annotate it, link it to another source and retrieve it through search without assistance.

- All Must requirements pass acceptance tests, including negative authorization tests.

- Demo is deployed over HTTPS with seeded sample data and a setup README.

- No real business data or private research material is used in the public demo.

# 7. Milestones and prioritization

1. Foundation: repository, auth and workspace access (P01–P02).

2. Library: resources, collections, tags, search (P03–P04, P07).

3. Knowledge: annotations and relationships (P05–P06).

4. Enhancement and release: graph if feasible, integration tests, demo and documentation (P08–P09).

No dates are committed until the deadline and team capacity are confirmed. Defer Should/Could capabilities before compromising security or core flows.

# 8. Risks and assumptions

| Risk | Mitigation |
| --- | --- |
| Scope creep | Restrict MVP to manually curated references |
| Unauthorized data access | Enforce workspace authorization at the trusted service boundary |
| Complex graph UI | Use a relationship list as the mandatory fallback |
| Duplicate or inconsistent data | Validate schemas and relationship uniqueness |
| Shared project ownership | Obtain contributor consent and confirm licensing, ownership and attribution before publishing |

# 9. Open decisions

Confirm course grading criteria, team responsibilities, target users, budget, graph priority, contributor permissions and open-source license. The SRS maps P01–P08 to concrete requirements; the MERN TDD describes the first implementation. No decision to rewrite the application or select a future stack is required for the course.

# 10. Open-source release readiness

The following requirements apply to the planned public-source release, not additional course MVP features. Preserve the existing P01–P10 priorities.

| ID | Product requirement | Release acceptance |
| --- | --- | --- |
| OS-P01 | Independent operation | A contributor can run a documented local instance without a mandatory paid service or vendor account |
| OS-P02 | Transparent contribution | Repository includes setup, architecture, contribution and security-reporting guidance; maintainership and review rules are documented |
| OS-P03 | Responsible publication | Rights holders approve publication under a selected open-source license; third-party code, assets and notices are reviewed; no secrets or private data are published |
| OS-P04 | Implementation independence | A replacement implementation can be evaluated against the same product requirements and behavior tests |

Open-source code does not imply public user data, public workspaces, free hosted service, or guaranteed support. Portable user-data export/import is a proposed post-course capability, subject to separate requirements and prioritization. No rewrite is required to release the MERN implementation as open source.