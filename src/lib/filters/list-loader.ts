// SPDX-License-Identifier: Apache-2.0

/**
 * Loader runner shared by the advanced-filter lists (/instances, /tasks).
 *
 * TanStack Router (1.169) aborts the running loader when a list is reloaded
 * while it is still loading, but does not start it again for the same URL: the
 * new query is lost, or the page goes blank when the first load of that URL is
 * the one aborted. So the runner owns the abort signal instead. Every router
 * load is reported to {@link onRouterLoad}, and a load that is still running is
 *
 *   - restarted when the browser is still on its URL (any reload: filters,
 *     Refresh, a row action, a connection or tenant switch). The running
 *     query is cancelled and the loader starts over with the latest filters
 *     and connection;
 *   - aborted when the browser went somewhere else.
 *
 * Results also carry the connection they came from ({@link useListSource}), so
 * a list never shows rows or errors of the previous connection.
 */

import { defaultParseSearch } from "@tanstack/react-router";
import React from "react";
import { api } from "../../api";
import { leaveStatusFocus } from "./status-focus";

// ── Connection the results belong to ──────────────────────────────────────

let source = 0;
const listeners = new Set<() => void>();
const errorSources = new WeakMap<object, number>();

if (typeof window !== "undefined") {
  // Fired on every connection switch, and followed by a router reload (app.tsx).
  window.addEventListener("conn:config-changed", () => {
    source++;
    notify();
  });
}

const notify = () => {
  for (const l of listeners) l();
};

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Identifies the current connection; changes on every connection switch. */
export const useListSource = (): number => React.useSyncExternalStore(subscribe, () => source);

/** True for a load error of a previous connection. Render errors have no source. */
export function isStaleListError(error: unknown, current: number): boolean {
  const from = typeof error === "object" && error ? errorSources.get(error) : undefined;
  return from !== undefined && from !== current;
}

// ── Runner ────────────────────────────────────────────────────────────────

export interface ListLocation {
  pathname: string;
  /** Query string, as in `location.search`. */
  searchStr: string;
}

interface Run {
  path: string;
  isOn: (location: ListLocation) => boolean;
  restart: () => void;
  leave: () => void;
}

const runs = new Set<Run>();
/** Reloads waiting for a check, per list path; only the last one counts. */
const waiting = new Map<string, object>();

/**
 * True while the list at `path` is being queried, or about to be. The router's
 * own `isLoading` is already false again when a list is reloaded in place.
 */
export const useListLoading = (path: string): boolean =>
  React.useSyncExternalStore(
    subscribe,
    () => waiting.has(path) || [...runs].some((r) => r.path === path),
  );

/**
 * Calls `reload` with the result of `check`; the list counts as loading
 * meanwhile. Skipped when a newer reload took over, when the connection changed
 * (that reloads by itself) or when the browser is no longer on the list.
 */
export async function reloadAfter<T>(
  path: string,
  check: Promise<T>,
  currentPathname: () => string,
  reload: (result: T) => void,
): Promise<void> {
  const token = {};
  const from = source;
  waiting.set(path, token);
  notify();
  try {
    const result = await check;
    if (waiting.get(path) !== token || from !== source) return;
    if (currentPathname().replace(/\/+$/, "") === path) reload(result);
  } finally {
    if (waiting.get(path) === token) {
      waiting.delete(path);
      notify();
    }
  }
}

/** Wired to the router's `onBeforeLoad` event in main.tsx. */
export function onRouterLoad(location: ListLocation): void {
  leaveStatusFocus(location.pathname);
  for (const run of [...runs]) {
    if (run.isOn(location)) run.restart();
    else run.leave();
  }
}

export interface ListLoadOptions<D, T> {
  /** Path of the list, e.g. "/instances". */
  path: string;
  /** Loader deps of this load. */
  deps: D;
  /** Loader deps for a parsed query string; may throw when it is invalid. */
  depsOf: (search: Record<string, unknown>) => D;
  load: (signal: AbortSignal) => Promise<T>;
}

export async function runListLoader<D, T extends object>({
  path,
  deps,
  depsOf,
  load,
}: ListLoadOptions<D, T>): Promise<T & { source: number }> {
  const key = JSON.stringify(deps);
  let controller = new AbortController();
  let restarted = false;
  let left = false;
  const run: Run = {
    path,
    isOn: ({ pathname, searchStr }) => {
      if (pathname.replace(/\/+$/, "") !== path) return false;
      try {
        return JSON.stringify(depsOf(defaultParseSearch(searchStr))) === key;
      } catch {
        return false;
      }
    },
    restart: () => {
      restarted = true;
      controller.abort();
    },
    leave: () => {
      left = true;
      controller.abort();
    },
  };
  runs.add(run);
  notify();
  try {
    for (;;) {
      // A connection switch reloads several times in a row, and installs the new
      // auth strategy last: start once, after all of it.
      await Promise.resolve();
      if (left) throw new DOMException("The list was left", "AbortError");
      restarted = false;
      controller = new AbortController();
      const from = source;
      const { tenantId } = api.config();
      const isCurrent = () => !restarted && from === source && tenantId === api.config().tenantId;
      try {
        const data = await untilAborted(load(controller.signal), controller.signal);
        if (!left && isCurrent()) return { ...data, source: from };
      } catch (e) {
        if (!left && isCurrent()) {
          if (typeof e === "object" && e) errorSources.set(e, from);
          throw e;
        }
      }
    }
  } finally {
    runs.delete(run);
    notify();
  }
}

/** Settles with `promise`, or rejects at once when the signal is aborted. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  ]);
}
