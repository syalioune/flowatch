# RUN-SYS-002: Style conformance for the community components

> **User Story ID**: RUN-SYS-002
> **Persona**: SYS
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.9)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As a maintainer, I want the new components to follow the design-system rules, so that looks, themes and densities apply uniformly.

**Acceptance Criteria:**

**Given** the PR's filter panels, jobs/tasks panels and migrate modal
**Then** inline `style={{…}}` is replaced by `.adv-*` / existing classes in `src/styles/components.css` using existing tokens, with computed-style assertions where canvas-adjacent
