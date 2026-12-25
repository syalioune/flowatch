# RUN-MIR-027: Copy as curl for non-Basic auth strategies

> **User Story ID**: RUN-MIR-027
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.13)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator on a Bearer or OIDC connection), I want Copy as curl to reproduce the request with the right credentials, so that I can replay a logged call in a terminal.

**Acceptance Criteria:**

**Given** a connection using the Bearer or OIDC auth strategy
**When** I use Copy as curl on an Inspector row
**Then** the command carries the real `Authorization: Bearer …` header instead of `-u user:password`, via the same intentional clipboard asymmetry as Basic (log stays redacted, clipboard has the real value)

**Given** a Basic connection
**Then** the existing `-u` output and the API-key header re-injection (Story 40.1) are unchanged

**Given** an OIDC token needs refreshing
**Then** the copied command uses the currently valid token (or a clear note when none is available) — never `undefined`
