# RUN-MIR-022: Task identity links panel

> **User Story ID**: RUN-MIR-022
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.5)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator), I want to see a task's assignee, owner, candidates and participants, so that I know who can act on it.

**Acceptance Criteria:**

**Given** `/tasks/$id`
**Then** `GET /runtime/tasks/{id}/identitylinks` renders assignee, owner, candidate users/groups and participants, with users linking to their identity detail
