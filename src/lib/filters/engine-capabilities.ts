// SPDX-License-Identifier: Apache-2.0

/**
 * Engine-version-dependent capabilities of the Flowable REST query endpoints
 * used by the advanced server-side filters.
 *
 * Every flag below was verified against the flowable-rest sources (the
 * `*QueryRequest` DTOs and the `*BaseResource` classes that apply them) at the
 * tags flowable-6.7.2, 6.8.0, 6.8.1, 7.0.0, 7.0.1, 7.1.0 and 7.2.0. A
 * 6.7.3-SNAPSHOT engine behaves like 6.7.2 (no tag exists; the 6.7.x line
 * did not add query fields). See docs/advanced-filters.md for the matrix.
 *
 * Flowable's request DTOs are `@JsonIgnoreProperties(ignoreUnknown = true)`:
 * a property the engine does not know is SILENTLY IGNORED — the filter would
 * look applied but match everything. That is why unsupported filters are
 * blocked client-side (with a visible reason) instead of being sent.
 */

import { api } from "../../api";

export interface EngineVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

/** Parse "7.2.0", "6.7.3-SNAPSHOT", "7.1.0.1" → {major, minor, patch}. */
export function parseEngineVersion(raw: string | null | undefined): EngineVersion | null {
  if (!raw) return null;
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(raw);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: m[3] !== undefined ? Number(m[3]) : 0,
    raw,
  };
}

export function versionAtLeast(v: EngineVersion | null, min: [number, number, number]): boolean {
  if (!v) return false;
  const [a, b, c] = min;
  if (v.major !== a) return v.major > a;
  if (v.minor !== b) return v.minor > b;
  return v.patch >= c;
}

export interface EngineCapabilities {
  /** Raw engine version string, or null when it could not be determined. */
  version: string | null;
  /** `taskId` on POST /query/tasks (TaskQueryRequest) — Flowable ≥ 7.0.1. */
  runtimeTaskIdFilter: boolean;
  /**
   * `processDefinitionKeyLike` / `processDefinitionNameLike` on
   * POST /query/process-instances and /query/historic-process-instances —
   * Flowable ≥ 7.1.0.
   */
  processDefinitionLikeFilters: boolean;
  /** sort=businessKey on POST /query/process-instances — Flowable ≥ 7.1.0. */
  runtimeProcessSortBusinessKey: boolean;
  /** sort=assignee / sort=owner on POST /query/tasks — Flowable ≥ 7.0.0. */
  runtimeTaskSortAssigneeOwner: boolean;
}

export type CapabilityFlag = Exclude<keyof EngineCapabilities, "version">;

/** Human-readable minimum version per flag — used in "not supported" hints. */
export const CAPABILITY_MIN_VERSION: Record<CapabilityFlag, string> = {
  runtimeTaskIdFilter: "7.0.1",
  processDefinitionLikeFilters: "7.1.0",
  runtimeProcessSortBusinessKey: "7.1.0",
  runtimeTaskSortAssigneeOwner: "7.0.0",
};

/**
 * Capabilities for a raw version string. An unknown version (engine
 * unreachable, unexpected format) gets the CONSERVATIVE 6.7 baseline so a
 * filter the engine might ignore is never sent.
 */
export function capabilitiesFor(rawVersion: string | null | undefined): EngineCapabilities {
  const v = parseEngineVersion(rawVersion);
  return {
    version: v ? v.raw : null,
    runtimeTaskIdFilter: versionAtLeast(v, [7, 0, 1]),
    processDefinitionLikeFilters: versionAtLeast(v, [7, 1, 0]),
    runtimeProcessSortBusinessKey: versionAtLeast(v, [7, 1, 0]),
    runtimeTaskSortAssigneeOwner: versionAtLeast(v, [7, 0, 0]),
  };
}

// One GET /management/engine per connection (baseUrl). Failures are not
// cached so the next list load retries.
let cache: { key: string; promise: Promise<EngineCapabilities> } | null = null;

export function loadEngineCapabilities(): Promise<EngineCapabilities> {
  const key = api.config().baseUrl;
  if (cache && cache.key === key) return cache.promise;
  const promise = api
    .ping()
    .then((info) => capabilitiesFor(info?.version))
    .catch(() => {
      if (cache?.key === key) cache = null;
      return capabilitiesFor(null);
    });
  cache = { key, promise };
  return promise;
}

/** Test / connection-switch hook. */
export function resetEngineCapabilitiesCache(): void {
  cache = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("conn:config-changed", resetEngineCapabilitiesCache);
}
