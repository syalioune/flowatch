# RUN-MIR-028: One-click status switch in the list filter bar

> **User Story ID**: RUN-MIR-028
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.14)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator scanning running work and history), I want to switch an Instances or Tasks list between its statuses in one click from the filter bar, so that seeing completed items does not require opening the panel, picking a status and pressing Apply.

**Acceptance Criteria:**

**Given** `/instances` or `/tasks`
**Then** the filter bar shows a status segmented control (Instances: Running / Completed / All; Tasks: Open / Completed / All) with the current status selected, replacing the muted default-status chip from Story 40.6; Active / Suspended stay in the full panel

**Given** I pick another status
**Then** it is applied immediately (page 1, one query), keeping every other applied filter, and an incompatible sort is reset visibly (existing toast behaviour); unapplied draft edits in the panel are preserved and still flagged as pending

**Given** a status makes an applied filter unsupported (e.g. history-only fields on a running list)
**Then** the switch is blocked with the same explicit reason the panel shows — never dropped silently

**Given** keyboard or screen-reader use
**Then** the control is a labelled `radiogroup` with arrow-key navigation and an announced result count; it is covered by a component test and an e2e asserting the issued `POST /query/*` endpoint changes

---

## v2+ Placeholder Epics (no stories — gated)
