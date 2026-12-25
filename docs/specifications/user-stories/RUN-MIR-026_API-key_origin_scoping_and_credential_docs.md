# RUN-MIR-026: API-key origin scoping and credential docs

> **User Story ID**: RUN-MIR-026
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.11)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira, I want the API key to go only to my engine, so that it cannot leak to another host.

**Acceptance Criteria:**

**Given** a `request()` with a `base` override
**Then** the key is attached only when the target origin equals the connection origin

**Given** `docs/deployment-guide.md`
**Then** it documents the key as a gateway credential stored plaintext in `localStorage` like the Basic password
