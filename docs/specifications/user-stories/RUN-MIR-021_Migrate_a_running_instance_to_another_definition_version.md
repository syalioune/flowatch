# RUN-MIR-021: Migrate a running instance to another definition version

> **User Story ID**: RUN-MIR-021
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.4)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator after a hotfix deployment), I want to move a running instance to another version of its definition, so that it continues on the fixed model.

**Acceptance Criteria:**

**Given** a running instance and other versions of the same key
**When** I open Migrate…
**Then** newer versions are preselectable (never a default downgrade) and current activities come from `GET /runtime/executions`; a truncated executions page blocks validation with an explicit error

**Given** a current activity id missing from the target BPMN
**Then** Migrate stays disabled until I map it; only changed ids are sent as `activityMappings` to `POST /runtime/process-instances/{id}/migrate`

**Given** success → the detail page remounts on the new version; failure → the modal stays open with the engine error
