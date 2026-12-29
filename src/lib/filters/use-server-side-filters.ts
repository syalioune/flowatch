// SPDX-License-Identifier: Apache-2.0

/**
 * useServerSideFilters — the state half of the advanced-filter list screens.
 *
 * Draft / applied filters live in the in-memory filter store (see
 * filter-store.ts for the sensitivity + isolation rationale). The hook only
 * exposes editing primitives; *running* the query is the route loader's job:
 * `apply()` / `reset()` / `removeChip()` / `switchStatus()` store the new applied filters and
 * call `reload()`, which the route implements as "go to page 1 (or
 * re-run the loader when already there)". Pagination + sorting stay
 * server-side via the loader's URL-driven deps.
 */

import React from "react";
import { type FilterChip, removeFilterChip } from "./active-filters";
import {
  type FilterPage,
  type FilterSession,
  getFilterSession,
  subscribeFilterSessions,
  updateFilterSession,
} from "./filter-store";
import type { VariableCondition } from "./variables";

type FilterShape = { variables: VariableCondition[]; status: string };

export interface UseServerSideFilters<T extends FilterShape> {
  draft: T;
  applied: T;
  panelOpen: boolean;
  advancedOpen: boolean;
  setDraft: (next: T | ((prev: T) => T)) => void;
  setPanelOpen: (open: boolean) => void;
  setAdvancedOpen: (open: boolean) => void;
  /** Store draft as applied → reload from page 1. */
  apply: () => void;
  /** Clear draft + applied → reload from page 1. */
  reset: () => void;
  /** Remove one applied filter (chip ×) from applied AND draft → reload. */
  removeChip: (key: string) => void;
  /** Change only the status, in applied AND draft → reload. No-op when unchanged. */
  switchStatus: (status: T["status"]) => void;
  chips: FilterChip[];
  /** Draft differs from applied (unapplied edits pending). */
  dirty: boolean;
}

export function useServerSideFilters<T extends FilterShape>(opts: {
  page: FilterPage;
  empty: () => T;
  describe: (f: T) => FilterChip[];
  /** Re-run the list query from page 1. */
  reload: () => void;
}): UseServerSideFilters<T> {
  const { page, empty, describe, reload } = opts;
  const snapshot = React.useSyncExternalStore(subscribeFilterSessions, () =>
    getFilterSession<T>(page, empty),
  ) as FilterSession<T>;

  const update = React.useCallback(
    (patch: (s: FilterSession<T>) => FilterSession<T>) =>
      updateFilterSession<T>(page, empty, patch),
    [page, empty],
  );

  const setDraft = React.useCallback(
    (next: T | ((prev: T) => T)) =>
      update((s) => ({
        ...s,
        draft: typeof next === "function" ? (next as (p: T) => T)(s.draft) : next,
      })),
    [update],
  );

  const apply = React.useCallback(() => {
    update((s) => ({ ...s, applied: s.draft }));
    reload();
  }, [update, reload]);

  const reset = React.useCallback(() => {
    update((s) => ({ ...s, draft: empty(), applied: empty() }));
    reload();
  }, [update, reload, empty]);

  const removeChip = React.useCallback(
    (key: string) => {
      update((s) => ({
        ...s,
        applied: removeFilterChip(s.applied, key, empty),
        draft: removeFilterChip(s.draft, key, empty),
      }));
      reload();
    },
    [update, reload, empty],
  );

  const switchStatus = React.useCallback(
    (status: T["status"]) => {
      if (getFilterSession<T>(page, empty).applied.status === status) return;
      update((s) => ({
        ...s,
        applied: { ...s.applied, status },
        draft: { ...s.draft, status },
      }));
      reload();
    },
    [page, empty, update, reload],
  );

  const chips = React.useMemo(() => describe(snapshot.applied), [describe, snapshot.applied]);
  const dirty = React.useMemo(
    () => JSON.stringify(snapshot.draft) !== JSON.stringify(snapshot.applied),
    [snapshot.draft, snapshot.applied],
  );

  return {
    draft: snapshot.draft,
    applied: snapshot.applied,
    panelOpen: snapshot.panelOpen,
    advancedOpen: snapshot.advancedOpen,
    setDraft,
    setPanelOpen: (open) => update((s) => ({ ...s, panelOpen: open })),
    setAdvancedOpen: (open) => update((s) => ({ ...s, advancedOpen: open })),
    apply,
    reset,
    removeChip,
    switchStatus,
    chips,
    dirty,
  };
}
