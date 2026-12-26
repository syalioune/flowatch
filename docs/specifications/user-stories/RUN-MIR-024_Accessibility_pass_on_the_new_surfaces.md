# RUN-MIR-024: Accessibility pass on the new surfaces

> **User Story ID**: RUN-MIR-024
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.8)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (a keyboard / screen-reader user), I want the new panels and modal to meet the existing a11y bar.

**Acceptance Criteria:**

**Given** the filter panels, definition picker and Migrate modal
**Then** `aria-controls` only references mounted nodes; `role="listbox"` has only options; validation issues use a non-chatty live region; `migrate-unmapped` is announced and tied to the disabled button via `aria-describedby`; focus lands on a stable target after a successful migrate
