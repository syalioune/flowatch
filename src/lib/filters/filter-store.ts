// SPDX-License-Identifier: Apache-2.0

/**
 * In-memory filter sessions for the advanced-filter list screens.
 *
 * Why not the URL / localStorage: filter values — variable values in
 * particular — may be sensitive (customer codes, amounts, personal data). They
 * live ONLY in the JS heap: never in the URL, the browser history, or any
 * persistent storage. A page reload starts from empty filters. Pagination and
 * sorting (non-sensitive) live in the URL search params, so Back/Forward and
 * "open detail → back" restore them via the router.
 *
 * Isolation: a session is keyed by `<active connection id>|<tenant>|<page>`.
 * Switching the Flowable connection or the tenant therefore shows a fresh,
 * empty filter state for that context; switching back restores the previous
 * one for the lifetime of the tab. Editing a connection's URL or credentials
 * drops its sessions: the values were typed for another target.
 *
 * A session holds the DRAFT (what the panel is editing) and the APPLIED
 * filters (what the loader sends). Both live here — not in component state —
 * because the route swaps between its pending / error / success components
 * on every load, which would otherwise reset an in-progress edit.
 */

import { api } from "../../api";
import { CONNECTION_TARGET_CHANGED, SAVED_CONNECTIONS_CHANGED } from "../nav-events";
import { getActiveConnection } from "../saved-connections";

export type FilterPage = "instances" | "tasks";

export interface FilterSession<T> {
  draft: T;
  applied: T;
  panelOpen: boolean;
  advancedOpen: boolean;
}

const sessions = new Map<string, FilterSession<unknown>>();
const listeners = new Set<() => void>();

export function filterSessionKey(page: FilterPage): string {
  let connId = "none";
  try {
    connId = getActiveConnection()?.id ?? "none";
  } catch {
    /* storage unavailable */
  }
  return `${connId}|${api.config().tenantId ?? ""}|${page}`;
}

export function getFilterSession<T>(page: FilterPage, empty: () => T): FilterSession<T> {
  const key = filterSessionKey(page);
  let s = sessions.get(key) as FilterSession<T> | undefined;
  if (!s) {
    s = { draft: empty(), applied: empty(), panelOpen: false, advancedOpen: false };
    sessions.set(key, s as FilterSession<unknown>);
  }
  return s;
}

/** Replace the session (immutable update → new snapshot identity). */
export function updateFilterSession<T>(
  page: FilterPage,
  empty: () => T,
  patch: (s: FilterSession<T>) => FilterSession<T>,
): FilterSession<T> {
  const key = filterSessionKey(page);
  const next = patch(getFilterSession(page, empty));
  sessions.set(key, next as FilterSession<unknown>);
  emit();
  return next;
}

/** Drop every session (tests; explicit "forget filters"). */
export function clearFilterSessions(): void {
  sessions.clear();
  emit();
}

export function subscribeFilterSessions(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit(): void {
  for (const l of listeners) l();
}

if (typeof window !== "undefined") {
  // Connection / tenant switches change the session key — re-render
  // subscribers so they read the session for the new context.
  window.addEventListener(SAVED_CONNECTIONS_CHANGED, emit);
  window.addEventListener("conn:config-changed", emit);
  window.addEventListener(CONNECTION_TARGET_CHANGED, (e) => {
    const prefix = `${(e as CustomEvent<{ id: string }>).detail.id}|`;
    for (const map of [sessions, views]) {
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
    }
    emit();
  });
}

// ── List view (page / size / sort / order) ────────────────────────────────
// The URL search params are the source of truth for pagination + sorting.
// The last resolved view is remembered per session key so plain links back
// to the list (e.g. the detail pages' "Back to tasks" → `/tasks`, no search)
// restore the page / sort the operator left. Non-sensitive by construction.

export interface ListView {
  page: number;
  size: number;
  /** Logical sort key; "" → endpoint default. */
  sort: string;
  order: "asc" | "desc";
}

const views = new Map<string, ListView>();

export function getListView(page: FilterPage): ListView | undefined {
  return views.get(filterSessionKey(page));
}

export function setListView(page: FilterPage, view: ListView): void {
  views.set(filterSessionKey(page), view);
}

export function clearListViews(): void {
  views.clear();
}
