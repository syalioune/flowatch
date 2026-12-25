# RUN-MIR-019: Advanced server-side filters for Instances and Tasks

> **User Story ID**: RUN-MIR-019
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.2)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator with thousands of instances), I want filters, sorting and paging executed by the engine, so that I can find the right instance or task without loading everything.

**Acceptance Criteria:**

**Given** `/instances` or `/tasks`
**When** I apply typed filters (including AND-combined variable conditions)
**Then** the query is sent via `POST /query/{process-instances,historic-process-instances,tasks,historic-task-instances}` through `request()` and a server pager reflects `total`

**Given** the connected engine cannot run a filter (6.7.x / 7.0.x / 7.1+ capability matrix)
**Then** Apply is blocked with an explicit reason — a filter is never dropped silently

**Given** a newer filter, page or sort supersedes a request
**Then** the older request is aborted; an unknown `?sort=` falls back to the default and is not remembered
