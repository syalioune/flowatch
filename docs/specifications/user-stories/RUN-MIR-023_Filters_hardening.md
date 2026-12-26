# RUN-MIR-023: Filters hardening

> **User Story ID**: RUN-MIR-023
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.7)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira, I want the filter screens to stay correct at scale and on every supported engine, so that results are trustworthy.

**Acceptance Criteria:**

**Given** `/instances`
**Then** the Activity column fetch is scoped to the page's instance ids and receives the abort signal

**Given** the Unassigned quick filter on a historic target
**Then** it is disabled with a reason; engine-unreachable errors are reported as such, not as a version gap

**Given** more than 500 process definitions
**Then** the picker searches server-side; date `equals` variable filters are range-only or hinted; Task `*Like` fields are version-gated once verified on 6.7 / 7.0
