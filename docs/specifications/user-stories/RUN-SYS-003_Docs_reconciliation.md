# RUN-SYS-003: Docs reconciliation

> **User Story ID**: RUN-SYS-003
> **Persona**: SYS
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.12)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As a maintainer, I want the docs to match the code, so that contributors are not misled.

**Acceptance Criteria:**

**Given** `docs/advanced-filters.md`
**Then** rows on abort scope, disabled-field behaviour, partial-row handling and 6.7 wildcard support match the code; `docs/index.md` lists it

**Given** `CLAUDE.md`
**Then** the "No TypeScript" convention is corrected to describe the TypeScript + Biome reality
