// SPDX-License-Identifier: Apache-2.0

/**
 * Process instances list route (Story 10.1) — canonical list archetype
 * (loader + four-state contract + EmptyState + RowActionMenu + TableSkeleton),
 * extended with advanced SERVER-SIDE filtering:
 *
 *   - Filters (incl. variable conditions) are executed by the engine via
 *     POST /query/process-instances (running / active / suspended) or
 *     POST /query/historic-process-instances (completed / all).
 *   - Pagination (start/size) and sorting (sort/order) are part of the same
 *     query body; the count comes from the engine's `total`.
 *   - page/size/sort/order live in the URL; filter values live only in the
 *     in-memory filter session (never URL / history / storage).
 *   - The loader's AbortSignal cancels a superseded query.
 */

import { createFileRoute, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import React from "react";
import { z } from "zod";
import {
  api,
  type FlowableHistoricActivity,
  type FlowablePage,
  type FlowableProcessInstance,
} from "../../api";
import { fmtTime, Icon, PageHead, toast } from "../../components";
import { InstanceFilterPanel } from "../../components/filters/InstanceFilterPanel";
import { ListPager } from "../../components/filters/ListPager";
import { summarizeActiveActivities } from "../../components/InstanceRuntimePanel";
import { CancelInstanceModal } from "../../lib/cancel-instance-modal";
import { EmptyState, emptyStates } from "../../lib/empty-states";
import { ErrorBox } from "../../lib/error-box";
import {
  capabilitiesFor,
  type EngineCapabilities,
  loadEngineCapabilities,
} from "../../lib/filters/engine-capabilities";
import { getFilterSession, getListView } from "../../lib/filters/filter-store";
import {
  FilterValidationError,
  type ListSearch,
  listSearchShape,
  resolveListView,
} from "../../lib/filters/list-search";
import {
  buildInstanceQuery,
  DEFAULT_INSTANCE_SORT,
  emptyInstanceFilters,
  INSTANCE_SORTS,
  instanceTarget,
  sortUnavailableReason,
} from "../../lib/filters/query-builders";
import { useEngineCapabilities } from "../../lib/filters/use-engine-capabilities";
import type { QueryTarget } from "../../lib/filters/variables";
import { type RowActionItem, RowActionMenu } from "../../lib/row-action-menu";
import { TableSkeleton } from "../../lib/table-skeleton";

// Engine-returned fields not on the typed FlowableProcessInstance DTO — same
// rationale as the legacy screens.tsx `Loose<T>` pattern.
type InstanceWide = FlowableProcessInstance & {
  processDefinitionName?: string;
  activityId?: string;
  startUserId?: string;
  endTime?: string;
};

const stateOf = (pi: { suspended?: boolean; ended?: boolean; endTime?: string }): string =>
  pi.endTime ? "completed" : pi.suspended ? "suspended" : pi.ended ? "ended" : "active";

// One-shot ceiling for the parallel active-activities request (one bounded call
// per page load, no per-row N+1) — fills the Activity column.
const ACTIVE_ACTIVITIES_BATCH_SIZE = 500;

export interface InstancesLoaderData {
  instances: FlowablePage<FlowableProcessInstance>;
  activeActivities: FlowablePage<FlowableHistoricActivity>;
  target: QueryTarget;
  caps: EngineCapabilities;
  page: number;
  size: number;
  /** Effective logical sort key. */
  sort: string;
  order: "asc" | "desc";
}

/**
 * Exported for unit tests. Builds the engine query from the APPLIED filters
 * of the current connection/tenant session + the URL view, then runs it
 * together with the bounded active-activities fetch.
 */
export const loadProcessInstances = async (
  search: ListSearch = {},
  signal?: AbortSignal,
): Promise<InstancesLoaderData> => {
  const caps = await loadEngineCapabilities();
  const view = resolveListView(
    "instances",
    search,
    INSTANCE_SORTS.map((o) => o.key),
  );
  const filters = getFilterSession("instances", emptyInstanceFilters).applied;
  const built = buildInstanceQuery(filters, {
    caps,
    page: view.page,
    size: view.size,
    sort: view.sort,
    order: view.order,
    connectionTenantId: api.config().tenantId ?? "",
  });
  if (!built.ok) throw new FilterValidationError(built.issues);
  const body = built.body;
  const [instances, activeActivities] = await Promise.all([
    built.target === "historic-process"
      ? api.queryHistoricProcessInstances(body, signal)
      : api.queryProcessInstances(body, signal),
    api.listHistoricActivities({
      finished: false,
      size: ACTIVE_ACTIVITIES_BATCH_SIZE,
      sort: "startTime",
    }),
  ]);
  return {
    instances,
    activeActivities,
    target: built.target,
    caps,
    page: view.page,
    size: view.size,
    sort: built.sort,
    order: view.order,
  };
};

// Build a Map<processInstanceId, activities[]> from a flat active-activities
// page. Exported for unit testing.
export const groupActivitiesByInstance = (
  activities: FlowableHistoricActivity[],
): Map<string, FlowableHistoricActivity[]> => {
  const map = new Map<string, FlowableHistoricActivity[]>();
  for (const a of activities) {
    const pid = a.processInstanceId;
    if (!pid) continue;
    const bucket = map.get(pid);
    if (bucket) bucket.push(a);
    else map.set(pid, [a]);
  }
  return map;
};

const instancesSearch = z.object(listSearchShape);

export const Route = createFileRoute("/instances/")({
  validateSearch: instancesSearch,
  loaderDeps: ({ search }) => ({
    page: search.page,
    size: search.size,
    sort: search.sort,
    order: search.order,
  }),
  loader: ({ deps, abortController }) => loadProcessInstances(deps, abortController.signal),
  staticData: {
    title: "Process instances",
    endpoints: [
      {
        method: "POST",
        path: "/query/process-instances",
        desc: "Query running instances (filters, paging, sorting)",
      },
      {
        method: "POST",
        path: "/query/historic-process-instances",
        desc: "Query completed / all instances",
      },
      {
        method: "DELETE",
        path: "/runtime/process-instances/{id}",
        desc: "Cancel instance",
      },
    ],
  },
  component: ProcessInstancesRoute,
  pendingComponent: () => (
    <PageChrome loading>
      <TableSkeleton columns={7} rows={6} />
    </PageChrome>
  ),
  errorComponent: ({ error, reset }) => (
    <PageChrome>
      <ErrorBox error={error} onRetry={reset} />
    </PageChrome>
  ),
});

/** URL navigation helpers shared by every route state (pending/error/ok). */
function useInstancesNav() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/instances/" });
  const router = useRouter();
  const go = React.useCallback(
    (patch: ListSearch) => navigate({ search: (prev) => ({ ...prev, ...patch }) }),
    [navigate],
  );
  /** Re-run the query from page 1 (after filters changed). */
  const reloadFirstPage = React.useCallback(() => {
    const current = search.page ?? getListView("instances")?.page ?? 1;
    const view = getListView("instances");
    // A sort that the (possibly new) endpoint cannot execute is reset to the
    // default — and the operator is told so (never silently).
    const filters = getFilterSession("instances", emptyInstanceFilters).applied;
    const target = instanceTarget(filters.status);
    const sortKey = search.sort ?? view?.sort ?? "";
    const opt = INSTANCE_SORTS.find((o) => o.key === sortKey);
    const patch: ListSearch = { page: 1 };
    void loadEngineCapabilities().then((caps) => {
      if (opt && sortUnavailableReason(opt, target, caps)) {
        patch.sort = DEFAULT_INSTANCE_SORT;
        toast({
          kind: "warn",
          text: `Sort reset to "Start time"`,
          sub: `Sorting by ${opt.label} is not available for this status.`,
          ttl: 5000,
        });
      }
      if (current !== 1 || patch.sort !== undefined) void go(patch);
      else void router.invalidate({ filter: (r) => r.routeId === "/instances/" });
    });
  }, [search.page, search.sort, go, router]);
  return { go, reloadFirstPage };
}

interface PageChromeProps {
  children: React.ReactNode;
  onRefresh?: () => void;
  total?: number | null;
  loading?: boolean;
}

function PageChrome({ children, onRefresh, total = null, loading = false }: PageChromeProps) {
  const caps = useEngineCapabilities();
  const { reloadFirstPage } = useInstancesNav();
  return (
    <div className="page">
      <PageHead
        title="Process instances"
        subtitle="Running and historic instances — filtered, paged and sorted by the engine."
        actions={
          <button type="button" className="btn" onClick={onRefresh} disabled={!onRefresh}>
            <Icon name="refresh" size={13} />
            Refresh
          </button>
        }
      />
      <InstanceFilterPanel caps={caps} total={total} loading={loading} reload={reloadFirstPage} />
      <div className="tbl-wrap">{children}</div>
    </div>
  );
}

function ProcessInstancesRoute() {
  const data = Route.useLoaderData();
  const instancesPage = data.instances;
  const historic = data.target === "historic-process";
  const activitiesByInstance = React.useMemo(
    () => groupActivitiesByInstance(data.activeActivities.data),
    [data.activeActivities.data],
  );
  const router = useRouter();
  const navigate = useNavigate();
  const { go } = useInstancesNav();
  const isLoading = useRouterState({ select: (s) => s.isLoading });
  const [cancelTarget, setCancelTarget] = React.useState<FlowableProcessInstance | null>(null);
  const cancelTriggerRef = React.useRef<HTMLElement | null>(null);
  const hasFilters =
    JSON.stringify(getFilterSession("instances", emptyInstanceFilters).applied) !==
    JSON.stringify(emptyInstanceFilters());

  const refresh = () => router.invalidate({ filter: (r) => r.routeId === "/instances/" });
  const openDetail = (id: string) => navigate({ to: "/instances/$id", params: { id } });
  const handleCancelSettled = () => {
    router.invalidate({ filter: (r) => r.routeId === "/instances/" });
  };

  const pager = (
    <ListPager
      idPrefix="instances"
      page={data.page}
      size={data.size}
      total={instancesPage.total}
      onPage={(p) => go({ page: p })}
      onSize={(s) => go({ size: s, page: 1 })}
      sort={data.sort}
      order={data.order}
      sortOptions={INSTANCE_SORTS}
      target={data.target}
      caps={data.caps ?? capabilitiesFor(null)}
      onSort={(k) => go({ sort: k, page: 1 })}
      onOrder={(o) => go({ order: o, page: 1 })}
      disabled={isLoading}
    />
  );

  if (instancesPage.data.length === 0) {
    const entry = hasFilters ? emptyStates.filteredResults : emptyStates.instances;
    return (
      <PageChrome onRefresh={refresh} total={instancesPage.total} loading={isLoading}>
        {entry ? <EmptyState entry={entry} /> : null}
        {instancesPage.total > 0 && pager}
      </PageChrome>
    );
  }

  return (
    <PageChrome onRefresh={refresh} total={instancesPage.total} loading={isLoading}>
      <table className="tbl" aria-busy={isLoading || undefined}>
        <thead>
          <tr>
            <th scope="col">Business key</th>
            <th scope="col">Definition</th>
            <th scope="col">Activity</th>
            <th scope="col">Started by</th>
            <th scope="col">Started</th>
            {historic && <th scope="col">Ended</th>}
            <th scope="col">State</th>
            <th scope="col"></th>
          </tr>
        </thead>
        <tbody>
          {instancesPage.data.map((raw) => {
            const p = raw as InstanceWide;
            const state = stateOf(p);
            const items: RowActionItem[] = [];
            if (!p.ended && !p.endTime) {
              items.push({
                label: "Cancel",
                danger: true,
                onSelect: () => setCancelTarget(p),
              });
            }
            const activeForRow = activitiesByInstance.get(p.id) ?? [];
            const activitySummary = p.endTime ? "—" : summarizeActiveActivities(activeForRow);
            const activityTitle =
              activeForRow.length > 0
                ? activeForRow.map((a) => a.activityName || a.activityId).join(", ")
                : undefined;
            return (
              <tr
                key={p.id}
                data-instance-id={p.id}
                tabIndex={0}
                style={{ cursor: "pointer" }}
                onClick={() => openDetail(p.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") openDetail(p.id);
                }}
              >
                <td className="mono">{p.businessKey || p.id}</td>
                <td>
                  {p.processDefinitionName || p.processDefinitionKey || p.processDefinitionId}
                </td>
                <td className="soft" data-testid="instance-activity-summary" title={activityTitle}>
                  {activitySummary}
                </td>
                <td className="mono mute">{p.startUserId || <span className="mute">—</span>}</td>
                <td className="mute mono">{fmtTime(p.startTime)}</td>
                {historic && (
                  <td className="mute mono">
                    {p.endTime ? fmtTime(p.endTime) : <span className="mute">—</span>}
                  </td>
                )}
                <td>
                  <span
                    className="badge"
                    data-tone={
                      state === "active" ? "ok" : state === "completed" ? "neutral" : "warn"
                    }
                  >
                    <span className="dot" />
                    <span className="sr-only">Status: </span>
                    {state}
                  </span>
                </td>
                <td
                  onClickCapture={(e) => {
                    const target = e.target as HTMLElement | null;
                    const trigger = target?.closest(
                      '[data-testid="row-action-trigger"]',
                    ) as HTMLElement | null;
                    if (trigger) cancelTriggerRef.current = trigger;
                  }}
                >
                  {items.length > 0 && (
                    <RowActionMenu
                      ariaLabel={`Actions for instance ${p.businessKey || p.id}`}
                      items={items}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pager}
      <CancelInstanceModal
        instance={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onSettled={handleCancelSettled}
        triggerRef={cancelTriggerRef}
      />
    </PageChrome>
  );
}
