# RUN-MIR-018: Optional per-connection API-key header

> **User Story ID**: RUN-MIR-018
> **Persona**: MIR
> **Epic**: 40 — Runtime Instances & Tasks — Advanced Filters, Instance Tabs, Migrate, API Key (Community PR #212)
> **Milestone**: 1.1.0
> **Source**: `_bmad-output/planning-artifacts/epics.md` (story 40.1)
> **State**: backlog
> **Labels**: type:user-story, state:backlog, area:run, release:1.1.0


As Mira (an operator whose engine sits behind an API gateway), I want an optional API key on each saved connection, so that Flowatch can reach `flowable-rest` through Gravitee/Kong without a proxy.

**Acceptance Criteria:**

**Given** the Add or Edit connection modal
**When** I enter an API key
**Then** it is stored per `SavedConnection` and sent in the header named by `VITE_APIKEY_HEADER` (default `X-APIKey`) next to the strategy's `Authorization` header, on every `request()` and multipart call

**Given** the header name is empty, malformed, or `Authorization`
**Then** it falls back to `X-APIKey` — the key can never shadow `Authorization`

**Given** the API Inspector shows the request
**Then** the key value is redacted to `***`, and a connection test ping sends only the tested connection's key (per-call, never via a shared provider)
