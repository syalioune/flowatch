# RUN-MIR-020: Instance detail Tasks and Jobs tabs with task links

> **User Story ID**: RUN-MIR-020
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.3)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator debugging one instance), I want its tasks and jobs next to the diagram, so that I can see what is waiting and act on stuck jobs.

**Acceptance Criteria:**

**Given** `/instances/$id`
**When** I open `?tab=tasks`
**Then** all user tasks (open and completed) are listed with every historic page loaded, open tasks linking to `/tasks/$id`

**Given** `?tab=jobs`
**Then** executable, timer, suspended and dead-letter jobs are shown in one table (dead-letter first) with execute / reschedule / move-to-executable / stacktrace actions using each job's own namespace; suspended jobs are read-only

**Given** an active user task on the Runtime tab or Audit timeline
**Then** it links to its task detail via `taskId`
