# RUN-MIR-025: Instance detail and migrate polish

> **User Story ID**: RUN-MIR-025
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.10)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira, I want migrate and the instance tabs to handle edge cases, so that I don't mis-migrate.

**Acceptance Criteria:**

**Given** the Migrate modal
**Then** target activities are limited to wait-state node types; suspended instances and suspended target versions are gated or confirmed

**Given** `/tasks/$id` after a reload
**Then** the identity-links panel refetches; the migrate e2e uses its own fixture key and cleans up its deployment
