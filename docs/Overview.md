**Version:** 0.2 | **Status:** Draft for team review | **Project type:** Collaborative knowledge management | **Initial implementation:** MERN course final project

Assigned is a collaborative research workspace for collecting, organizing, annotating, connecting and retrieving knowledge. The initial MERN implementation fulfills the college course requirements and provides a portfolio artifact. The long-term product is intended to be independently maintainable and suitable for open-source development, subject to contributor rights and release approval.

# 1. Problem discovery

Research materials are often scattered across browser bookmarks, messaging applications, documents and personal notes. Teams may lose context about why a source was saved, repeat research, or struggle to connect evidence with conclusions. These are product hypotheses to validate through short interviews or a team pilot, not established research findings.

# 2. Product vision

Help individuals and small research teams turn scattered information into an organized, navigable network of knowledge. Assigned is not a general document editor, file storage service, AI research assistant or replacement for a full citation manager.

# 3. Target users

- Primary: university students working on group research and assignments.

- Secondary: independent researchers and developers gathering technical references.

- Example: a team preparing a literature review collects journal links, assigns tags, writes annotations and connects evidence that supports or contradicts a finding.

# 4. Value proposition

A shared research library that preserves the context of each source and makes relationships between sources explicit. Unlike a simple bookmark list, Assigned gives each source a purpose within a research workspace. Unlike a full wiki, the focus is on structured resources and evidence relationships rather than editing long documents.

# 5. Product concepts

- Workspace: a private personal or shared research project.

- Resource: a saved journal reference, web page, dataset reference or standalone note.

- Collection and tag: organizational mechanisms for grouping and filtering.

- Annotation: a member's contextual note on a resource.

- Relationship: a directed, labeled connection between two resources, such as supports, contradicts, references or related to.

# 6. Core workflow

```mermaid
flowchart LR
 A[Create workspace] --> B[Collect resources]
 B --> C[Organize and annotate]
 C --> D[Connect evidence]
 D --> E[Search and retrieve]
 E --> C
```

# 7. MVP and boundaries

| MVP | Later |
| --- | --- |
| Authentication and workspace roles | Public workspaces and SSO |
| Manual resource entry and editing | Automated URL metadata and imports |
| Collections, tags and annotations | PDF uploads and inline highlighting |
| Typed relationships (list required; graph optional) | Advanced graph exploration |
| Search and filtering | Semantic search and AI |
| Invite existing registered users | Email invitations and live collaboration |

The MVP works without a paid API, proprietary datasets or another deployed product. URLs point to external resources; Assigned does not copy their contents.

# 8. Validation and feasibility

Interview or observe a small number of students, then run a pilot with a sample research project. Ask how they save sources, find them again and explain connections. Test the end-to-end workflow with at least two accounts. Use sample or public references, not confidential coursework or copyrighted full text.

# 9. Portfolio and team governance

Showcase workspace authorization, typed relationships, search, API design, tests and a deployed demo; demonstrate MongoDB document modeling specifically in the course implementation. Agree in writing on repository ownership, contributor rights, licensing, attribution and permission to publish the code and portfolio material. Open-source publication is a separate release decision, not an automatic consequence of completing the course. Keep Assigned separate from the Jaya Perkasa Blambangan ERP and its data.

# 10. Documentation and open decisions

The child pages contain the stack-independent PRD (what and why), SRS (testable behavior), and the MERN-specific TDD (current implementation design). A later implementation may use Rust or another stack without changing product requirements unless the product behavior itself changes. Suggested repository filenames: `00-ideation.md`, `01-prd.md`, `02-srs.md`, `03-tdd.md`.

Confirm the course rubric, deadline, team size, feature scope, hosting budget, and licensing with the team. All proposed targets and implementation choices remain subject to review.

# 11. Open-source product direction

The product should remain useful when independently hosted or maintained by other contributors. Prefer documented behavior, portable data concepts and minimal mandatory third-party services. Source-code openness does not mean that research workspaces or user data become public.

The academic milestone is a working MERN release. Before a separate public source release, resolve ownership and license, prepare contributor and setup documentation, review dependency and asset licenses, and remove secrets and private data. Rust is a possible future implementation, not a committed roadmap item.