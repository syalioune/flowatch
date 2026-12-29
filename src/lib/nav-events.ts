// SPDX-License-Identifier: Apache-2.0

/**
 * Cross-component invalidation events.
 *
 * The window-event names collected here are dispatched from one component and
 * listened on in another (typically `src/app.tsx`). Hoisting them to a single
 * module means a typo in either side breaks the build instead of silently
 * dropping the event at runtime.
 *
 * See CLAUDE.md "Event-driven API log" for the broader pattern (the in-memory
 * API_LOG dispatches `api:log` per call — that one stays inline at the dispatch
 * site because its consumer surface is narrow). This module collects only the
 * load-bearing cross-component event names.
 *
 * Hoist origin: Story 12.2 (Epic 11 retro A-2) — 7 dispatch sites at hoist
 * time:
 *   - src/routes/tasks/index.tsx (handleClaim / handleUnclaim / handleComplete)
 *   - src/components/TaskFormPanel.tsx (form submit success)
 *   - src/lib/delegate-task-modal.tsx (delegate submit success)
 *   - src/components/TaskDetail.tsx (resolve success)
 *   - src/lib/cancel-instance-modal.tsx (cancel success)
 *   - src/lib/start-instance-modal.tsx (start success)
 *   - src/routes/jobs/index.tsx (Story 12.2 handleExecute success — first
 *     new consumer added by the hoisting PR itself).
 *
 * Listener (sole): src/app.tsx's `refreshNavCounts` effect.
 */
export const NAV_INVALIDATE_COUNTS = "nav:invalidate-counts" as const;

/**
 * Cross-component invalidation event dispatched by the saved-connections
 * CRUD module (`src/lib/saved-connections.ts`) on every write — add / update
 * / delete / set-active.
 *
 * Listeners: the SettingsModal Manage-connections panel + the Topbar
 * `.connection-switch` chip popover. Both re-read `loadConnections()` on
 * receipt; no prop drilling.
 *
 * Hoist origin: Story 23.1 (FR-49).
 */
export const SAVED_CONNECTIONS_CHANGED = "saved-connections:changed" as const;

/**
 * A saved connection now points at another target: its URL, service path, API
 * key or credentials changed. Detail: `{ id }` of the connection. Dispatched by
 * `updateConnection` before {@link SAVED_CONNECTIONS_CHANGED}.
 *
 * Listeners: `filter-store.ts` drops the filters of that connection, then
 * `src/app.tsx` sends an open list back to page 1 when it is the active one.
 *
 * Origin: Story 40.14.
 */
export const CONNECTION_TARGET_CHANGED = "saved-connections:target-changed" as const;

/**
 * Open the Settings modal on the Connection tab.
 *
 * Dispatched by {@link BearerAuthStrategy}'s `onUnauthorized` (Story 28.3) when
 * the engine returns 401 so the operator can locate and edit their active
 * connection. The app-level listener ([src/app.tsx](../app.tsx)) opens
 * `<SettingsModal>` with its initial tab set to `"connection"`. The
 * Authentication tab was removed in Story 34.1 amendments — auth is now edited
 * via the connection row's Edit button in {@link ManageConnectionsPanel}.
 * OIDC (Story 28.4) MAY also reuse this seam, though its primary 401 recovery
 * is silent-renew, not open-Settings.
 *
 * Hoist origin: Story 28.3 (FR-4). Per CLAUDE.md "never use bare string
 * literals in dispatch sites" — always dispatch via this constant.
 */
export const OPEN_SETTINGS_AUTH = "settings:open-auth" as const;
