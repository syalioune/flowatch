// SPDX-License-Identifier: Apache-2.0

/**
 * Tasks list route (Story 11.1) — canonical list archetype (loader +
 * four-state contract + EmptyState + RowActionMenu + TableSkeleton) with the
 * search-param-driven Mine / Unassigned / All quick filter, extended with
 * advanced SERVER-SIDE filtering:
 *
 *   - Filters (incl. process- and task-variable conditions) are executed by
 *     the engine via POST /query/tasks (open / active / suspended) or
 *     POST /query/historic-task-instances (completed / all).
 *   - Pagination (start/size) and sorting (sort/order) are part of the same
 *     query body; the count comes from the engine's `total`.
 *   - page/size/sort/order + assignee live in the URL; filter values live
 *     only in the in-memory filter session (never URL / history / storage).
 *   - The loader's AbortSignal cancels a superseded query.
 */

import {
  createFileRoute,
  Link,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import React from "react";
import { z } from "zod";
import { api, type FlowablePage, type FlowableTask } from "../../api";
import { fmtDue, fmtTime, Icon, PageHead, toast } from "../../components";
import { ListPager } from "../../components/filters/ListPager";
import { TaskFilterPanel } from "../../components/filters/TaskFilterPanel";
import { DelegateTaskModal } from "../../lib/delegate-task-modal";
import { EmptyState, emptyStates } from "../../lib/empty-states";
import { ErrorBox } from "../../lib/error-box";
import {
  capabilitiesFor,
  type EngineCapabilities,
  loadEngineCapabilities,
} from "../../lib/filters/engine-capabilities";
import {
  getFilterSession,
  getListView,
  subscribeFilterSessions,
} from "../../lib/filters/filter-store";
import {
  isStaleListError,
  reloadAfter,
  runListLoader,
  useListLoading,
  useListSource,
} from "../../lib/filters/list-loader";
import {
  FilterValidationError,
  type ListSearch,
  listSearchShape,
  resolveListView,
} from "../../lib/filters/list-search";
import {
  buildAnyTaskQuery,
  DEFAULT_TASK_SORT,
  emptyTaskFilters,
  sortUnavailableReason,
  TASK_SORTS,
  taskTarget,
} from "../../lib/filters/query-builders";
import { useEngineCapabilities } from "../../lib/filters/use-engine-capabilities";
import type { QueryTarget } from "../../lib/filters/variables";
import { NAV_INVALIDATE_COUNTS } from "../../lib/nav-events";
import { type RowActionItem, RowActionMenu } from "../../lib/row-action-menu";
import { TableSkeleton } from "../../lib/table-skeleton";

// Engine-returned fields not on the typed FlowableTask DTO — same rationale
// as the legacy screens.tsx `Loose<T>` pattern.
type TaskWide = FlowableTask & {
  candidateGroup?: string;
  processDefinitionName?: string;
  processDefinitionKey?: string;
  endTime?: string;
};

// No `.default("all")`: a schema default makes the router rewrite a bare `/tasks`
// to `/tasks?assignee=all`, which supersedes (aborts) the first load. The
// loader forwards the router's AbortSignal into fetch, so that abort rejected
// and blanked the page on every direct load / reload. An absent `assignee`
// means "all" and is resolved where it is read.
const tasksSearch = z.object({
  assignee: z.enum(["me", "all", "unassigned"]).optional(),
  ...listSearchShape,
});
const tasksDeps = (search: z.infer<typeof tasksSearch>) => ({
  assignee: search.assignee ?? ("all" as TasksAssignee),
  page: search.page,
  size: search.size,
  sort: search.sort,
  order: search.order,
});

export type TasksAssignee = "me" | "all" | "unassigned";

export interface TasksLoaderData {
  tasks: FlowablePage<FlowableTask>;
  target: QueryTarget;
  caps: EngineCapabilities;
  page: number;
  size: number;
  sort: string;
  order: "asc" | "desc";
}

// Exported for unit testing. Combines the URL quick filter (assignee), the
// URL view (page/size/sort/order) and the APPLIED advanced filters of the
// current connection/tenant session into one engine query.
export const loadTasks = async (
  assignee: TasksAssignee,
  search: ListSearch = {},
  signal?: AbortSignal,
): Promise<TasksLoaderData> => {
  // Trim before truthy-check so a whitespace-only username (`" "`) is treated
  // as "missing" per AC-1's "empty / missing" wording.
  const username = api.config().username?.trim() ?? "";
  // AC-6: fire the warning toast at loader time (not inside TasksRoute) so it
  // reaches the operator even when the loader call subsequently rejects.
  // Deferred so the Toaster's `app:toast` listener is registered first.
  if (assignee === "me" && !username) {
    setTimeout(() => {
      toast({
        kind: "warn",
        text: "No username configured — showing all tasks.",
        sub: "Set a username in Settings to filter by 'Mine'.",
        ttl: 6000,
      });
    }, 0);
  }
  const caps = await loadEngineCapabilities();
  signal?.throwIfAborted();
  const view = resolveListView(
    "tasks",
    search,
    TASK_SORTS.map((o) => o.key),
  );
  const filters = getFilterSession("tasks", emptyTaskFilters).applied;
  const built = buildAnyTaskQuery(filters, {
    caps,
    page: view.page,
    size: view.size,
    sort: view.sort,
    order: view.order,
    connectionTenantId: api.config().tenantId ?? "",
    // "me" without a username degrades to "all" (AC-1).
    assigneeMode: assignee === "me" && !username ? "all" : assignee,
    username,
  });
  if (!built.ok) throw new FilterValidationError(built.issues);
  const tasks =
    built.target === "historic-task"
      ? await api.queryHistoricTasks(built.body, signal)
      : await api.queryTasks(built.body, signal);
  return {
    tasks,
    target: built.target,
    caps,
    page: view.page,
    size: view.size,
    sort: built.sort,
    order: view.order,
  };
};

// Overdue red, ≤24h amber, else green. Local-only helper — not exported.
const dueTone = (due: string): "bad" | "warn" | "ok" => {
  const t = new Date(due).getTime();
  if (t < Date.now()) return "bad";
  if (t < Date.now() + 86400000) return "warn";
  return "ok";
};

// High amber, low grey, default green. Flowable's default priority is 50.
const priTone = (p: number | undefined): "warn" | "mute" | "ok" => {
  const v = p ?? 50;
  if (v >= 75) return "warn";
  if (v <= 25) return "mute";
  return "ok";
};

export const Route = createFileRoute("/tasks/")({
  validateSearch: tasksSearch,
  loaderDeps: ({ search }) => tasksDeps(search),
  loader: ({ deps }) =>
    runListLoader({
      path: "/tasks",
      deps,
      depsOf: (search) => tasksDeps(tasksSearch.parse(search)),
      load: (signal) => loadTasks(deps.assignee, deps, signal),
    }),
  staticData: {
    title: "Tasks",
    endpoints: [
      { method: "POST", path: "/query/tasks", desc: "Query open tasks (filters, paging, sorting)" },
      {
        method: "POST",
        path: "/query/historic-task-instances",
        desc: "Query completed / all tasks",
      },
    ],
  },
  component: TasksRoute,
  pendingComponent: TasksPending,
  errorComponent: TasksError,
});

interface PageChromeProps {
  children: React.ReactNode;
  onRefresh?: () => void;
  total?: number | null;
  loading?: boolean;
}

function PageChrome({ children, onRefresh, total = null, loading = false }: PageChromeProps) {
  const { assignee, onFilterChange, reloadFirstPage } = useFilterNav();
  const caps = useEngineCapabilities();
  const username = api.config().username?.trim() ?? "";
  // APPLIED status (not the draft): it is what the loader sends.
  const status = React.useSyncExternalStore(
    subscribeFilterSessions,
    () => getFilterSession("tasks", emptyTaskFilters).applied.status,
  );
  const historicStatus = taskTarget(status) === "historic-task";
  return (
    <div className="page">
      <PageHead
        title="Tasks"
        subtitle="Work assigned to you or available to claim — filtered, paged and sorted by the engine."
        actions={
          <button type="button" className="btn" onClick={onRefresh} disabled={!onRefresh}>
            <Icon name="refresh" size={13} />
            Refresh
          </button>
        }
      />
      <div
        className="seg-row"
        data-testid="tasks-assignee-filter"
        style={{ padding: "0 0 12px 0" }}
      >
        <button
          type="button"
          className="seg-btn"
          data-on={assignee === "me" ? "1" : "0"}
          onClick={() => onFilterChange("me")}
        >
          Mine
        </button>
        <button
          type="button"
          className="seg-btn"
          data-on={assignee === "unassigned" ? "1" : "0"}
          onClick={() => onFilterChange("unassigned")}
          disabled={historicStatus}
          aria-describedby={historicStatus ? "tasks-unassigned-reason" : undefined}
        >
          Unassigned
        </button>
        <button
          type="button"
          className="seg-btn"
          data-on={assignee === "all" ? "1" : "0"}
          onClick={() => onFilterChange("all")}
        >
          All
        </button>
        {historicStatus && (
          <span id="tasks-unassigned-reason" className="seg-reason">
            "Unassigned" is not available{" "}
            {status === "all" ? "when the status is All" : "for completed tasks"}.
          </span>
        )}
      </div>
      <TaskFilterPanel
        caps={caps}
        total={total}
        loading={loading}
        assigneeMode={assignee === "me" && !username ? "all" : assignee}
        username={username}
        reload={reloadFirstPage}
      />
      <div className="tbl-wrap">{children}</div>
    </div>
  );
}

function useFilterNav() {
  const assignee: TasksAssignee = Route.useSearch().assignee ?? "all";
  const navigate = useNavigate({ from: "/tasks/" });
  const router = useRouter();
  const go = React.useCallback(
    (patch: ListSearch & { assignee?: TasksAssignee }) =>
      navigate({ search: (prev) => ({ ...prev, ...patch }) }),
    [navigate],
  );
  // Quick-filter change narrows the result set → back to page 1.
  const onFilterChange = (next: TasksAssignee) => go({ assignee: next, page: 1 });
  const reloadFirstPage = React.useCallback(() => {
    const run = (caps: EngineCapabilities) => {
      // The router's latest location: during a load, the rendered one is older.
      // An invalid search keeps its error screen.
      const search = tasksSearch.safeParse(router.latestLocation.search).data;
      const view = getListView("tasks");
      const current = search?.page ?? view?.page ?? 1;
      const filters = getFilterSession("tasks", emptyTaskFilters).applied;
      const sortKey = search?.sort ?? view?.sort ?? "";
      const opt = TASK_SORTS.find((o) => o.key === sortKey);
      const patch: ListSearch = { page: 1 };
      // A sort that the (possibly new) endpoint cannot execute is reset to the
      // default — and the operator is told so (never silently).
      const reason = opt && sortUnavailableReason(opt, taskTarget(filters.status), caps);
      if (reason) {
        patch.sort = DEFAULT_TASK_SORT;
        toast({
          kind: "warn",
          text: 'Sort reset to "Created"',
          sub: `Cannot sort by ${opt.label}. ${reason}`,
          ttl: 5000,
        });
      }
      if (current !== 1 || patch.sort !== undefined) void go(patch);
      else void router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
    };
    const pathname = () => router.latestLocation.pathname;
    void reloadAfter("/tasks", loadEngineCapabilities(), pathname, run);
  }, [go, router]);
  return { assignee: assignee as TasksAssignee, onFilterChange, reloadFirstPage, go };
}

function TasksPending() {
  return (
    <PageChrome loading>
      <TableSkeleton columns={5} rows={6} />
    </PageChrome>
  );
}

interface TasksErrorProps {
  error: Error;
  reset: () => void;
}

function TasksError({ error, reset }: TasksErrorProps) {
  const source = useListSource();
  if (isStaleListError(error, source)) return <TasksPending />;
  return (
    <PageChrome>
      <ErrorBox error={error} onRetry={reset} />
    </PageChrome>
  );
}

function TasksRoute() {
  const loaded = Route.useLoaderData();
  const data = loaded.tasks;
  const historic = loaded.target === "historic-task";
  const { go } = useFilterNav();
  const routerLoading = useRouterState({ select: (s) => s.isLoading });
  const isLoading = useListLoading("/tasks") || routerLoading;
  const source = useListSource();
  const hasFilters =
    JSON.stringify(getFilterSession("tasks", emptyTaskFilters).applied) !==
    JSON.stringify(emptyTaskFilters());
  const router = useRouter();
  const navigate = useNavigate();
  // Trim so a whitespace-only username triggers the AC-6 warning + the AC-7
  // Unclaim-visibility predicate behaves consistently with the loader.
  const cfgUsername = api.config().username?.trim() ?? "";

  // Story 11.2: optimistic-UI Map archetype (second application; 9.4 was the
  // first). RC-3-safe: every mutation replaces the Map/Set identity so React
  // re-renders. Per Story 11.2 Dev Notes "Why the asymmetric optimistic shape":
  //   - Claim flips Assignee immediately (toggle-with-flip-immediately)
  //   - Complete uses busy-flag-then-reload (remove-with-confirmation-from-engine)
  const [optimisticClaimed, setOptimisticClaimed] = React.useState<Map<string, string>>(new Map());
  const [optimisticComplete, setOptimisticComplete] = React.useState<Set<string>>(new Set());
  // Story 11.4: Delegate modal target. Per CLAUDE.md modal triggerRef
  // convention, the focus-restore target is the last-clicked row's
  // RowActionMenu trigger.
  const [delegateTarget, setDelegateTarget] = React.useState<FlowableTask | null>(null);
  const delegateTriggerRef = React.useRef<HTMLElement | null>(null);
  // An open dialog belongs to the connection it was opened on.
  const [dialogSource, setDialogSource] = React.useState(source);
  if (dialogSource !== source) {
    setDialogSource(source);
    setDelegateTarget(null);
  }

  const refresh = () => router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
  const openDetail = (id: string) => navigate({ to: "/tasks/$id", params: { id } });

  // Story 11.2 AC-1: optimistic claim with revert-on-failure.
  const handleClaim = async (t: TaskWide) => {
    if (!cfgUsername) {
      toast({
        kind: "warn",
        text: "No username configured",
        sub: "Set a username in Settings to claim tasks.",
        ttl: 6000,
      });
      return;
    }
    setOptimisticClaimed((m) => new Map(m).set(t.id, cfgUsername));
    try {
      await api.taskAction(t.id, "claim", { assignee: cfgUsername });
      toast({ kind: "ok", text: `Claimed: ${t.name || t.id}`, ttl: 3000 });
      await router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
      window.dispatchEvent(new CustomEvent(NAV_INVALIDATE_COUNTS));
      setOptimisticClaimed((m) => {
        const copy = new Map(m);
        copy.delete(t.id);
        return copy;
      });
    } catch (err) {
      // Revert the optimistic flip — engine state unchanged.
      setOptimisticClaimed((m) => {
        const copy = new Map(m);
        copy.delete(t.id);
        return copy;
      });
      toast({
        kind: "err",
        text: "Claim failed",
        sub: (err as Error)?.message ?? String(err),
        ttl: 8000,
      });
    }
  };

  // Story 11.5: Unclaim handler — reuses the 11.2 optimisticClaimed Map with
  // `""` as the empty-string sentinel. The effectiveAssignee resolution
  // (optimisticClaimed.get(t.id) ?? t.assignee ?? "") correctly overrides the
  // engine's assignee with `""` during the optimistic window. No new state
  // structure; the Claim/Unclaim toggle is closed by symmetric reuse of the
  // existing Map (intentional — do not refactor into two Maps).
  //
  // Live-engine note: Flowable 7.2 does NOT expose an `action: "unclaim"`
  // verb (the engine returns `{"exception": "Invalid action: 'unclaim'."}`).
  // The supported pattern is `action: "claim"` with `assignee: null`, which
  // re-claims the task with a cleared assignee. Verified by direct REST
  // probe against `flowable-rest:7.2.0` on 2026-05-25.
  const handleUnclaim = async (t: TaskWide) => {
    setOptimisticClaimed((m) => new Map(m).set(t.id, ""));
    try {
      await api.taskAction(t.id, "claim", { assignee: null });
      toast({ kind: "ok", text: `Unclaimed: ${t.name || t.id}`, ttl: 3000 });
      await router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
      window.dispatchEvent(new CustomEvent(NAV_INVALIDATE_COUNTS));
      setOptimisticClaimed((m) => {
        const copy = new Map(m);
        copy.delete(t.id);
        return copy;
      });
    } catch (err) {
      setOptimisticClaimed((m) => {
        const copy = new Map(m);
        copy.delete(t.id);
        return copy;
      });
      toast({
        kind: "err",
        text: "Unclaim failed",
        sub: (err as Error)?.message ?? String(err),
        ttl: 8000,
      });
    }
  };

  // Story 11.2 AC-2: busy-flag-then-reload. Engine is source of truth; reload
  // on both success and failure to converge the list.
  const handleComplete = async (t: TaskWide) => {
    setOptimisticComplete((s) => new Set(s).add(t.id));
    try {
      await api.taskAction(t.id, "complete");
      toast({ kind: "ok", text: `Completed: ${t.name || t.id}`, ttl: 3000 });
      await router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
      window.dispatchEvent(new CustomEvent(NAV_INVALIDATE_COUNTS));
      setOptimisticComplete((s) => {
        const copy = new Set(s);
        copy.delete(t.id);
        return copy;
      });
    } catch (err) {
      setOptimisticComplete((s) => {
        const copy = new Set(s);
        copy.delete(t.id);
        return copy;
      });
      toast({
        kind: "err",
        text: "Complete failed",
        sub: (err as Error)?.message ?? String(err),
        ttl: 8000,
      });
      // Engine may have completed the task in a parallel session — reload to
      // converge.
      void router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
    }
  };

  // AC-6 warning toast lives in the loader — fires once per route visit even
  // when the loader call subsequently rejects on engine 401.

  const pager = (
    <ListPager
      idPrefix="tasks"
      page={loaded.page}
      size={loaded.size}
      total={data.total}
      onPage={(p) => go({ page: p })}
      onSize={(s) => go({ size: s, page: 1 })}
      sort={loaded.sort}
      order={loaded.order}
      sortOptions={TASK_SORTS}
      target={loaded.target}
      caps={loaded.caps ?? capabilitiesFor(null)}
      onSort={(k) => go({ sort: k, page: 1 })}
      onOrder={(o) => go({ order: o, page: 1 })}
      disabled={isLoading}
    />
  );

  // Rows of the previous connection, until the new one answers.
  if (loaded.source !== source) return <TasksPending />;

  if (data.data.length === 0) {
    const entry = hasFilters ? emptyStates.filteredResults : emptyStates.tasks;
    return (
      <PageChrome onRefresh={refresh} total={data.total} loading={isLoading}>
        {entry ? <EmptyState entry={entry} /> : null}
        {data.total > 0 && pager}
      </PageChrome>
    );
  }

  return (
    <PageChrome onRefresh={refresh} total={data.total} loading={isLoading}>
      <table className="tbl" aria-busy={isLoading || undefined}>
        <thead>
          <tr>
            <th scope="col">Task name</th>
            <th scope="col">Assignee</th>
            <th scope="col">Process instance</th>
            <th scope="col">Due date</th>
            <th scope="col">Priority</th>
            {historic && <th scope="col">Completed</th>}
            <th scope="col"></th>
          </tr>
        </thead>
        <tbody>
          {data.data.map((raw) => {
            const t = raw as TaskWide;
            // Completed (historic) tasks have no runtime task detail / actions;
            // their row opens the owning process instance instead.
            const completed = !!t.endTime;
            // Story 11.2 AC-3: effectiveAssignee folds the optimistic Map over
            // the engine value, so the column + visibility predicates flip
            // immediately on a claim while the API call settles.
            const effectiveAssignee = optimisticClaimed.get(t.id) ?? t.assignee ?? "";
            const isMine = !!effectiveAssignee && effectiveAssignee === cfgUsername;
            const isCompleting = optimisticComplete.has(t.id);
            // Per-row action menu items (open tasks only).
            //   Claim — only when unassigned (Story 11.2)
            //   Complete — always (Story 11.2; disabled while busy)
            //   Delegate… — always (Story 11.4)
            //   Unclaim — only when effectiveAssignee === cfg.username (Story 11.5)
            const items: RowActionItem[] = completed
              ? []
              : ([
                  !effectiveAssignee && {
                    label: "Claim",
                    onSelect: () => handleClaim(t),
                  },
                  {
                    label: "Complete",
                    disabled: isCompleting,
                    onSelect: () => handleComplete(t),
                  },
                  {
                    label: "Delegate…",
                    onSelect: () => setDelegateTarget(t),
                  },
                  isMine && {
                    label: "Unclaim",
                    onSelect: () => handleUnclaim(t),
                  },
                ].filter(Boolean) as RowActionItem[]);
            const open = () => {
              if (!completed) openDetail(t.id);
              else if (t.processInstanceId)
                navigate({ to: "/instances/$id", params: { id: t.processInstanceId } });
            };

            return (
              <tr
                key={t.id}
                data-task-id={t.id}
                tabIndex={0}
                style={{ cursor: completed && !t.processInstanceId ? "default" : "pointer" }}
                onClick={open}
                onKeyDown={(e) => {
                  if (e.key === "Enter") open();
                }}
              >
                <td>
                  <b style={{ fontWeight: 500 }}>{t.name || t.id}</b>
                </td>
                <td className="mono">
                  {effectiveAssignee ? (
                    effectiveAssignee
                  ) : t.candidateGroup ? (
                    `group:${t.candidateGroup}`
                  ) : (
                    <span className="mute">unclaimed</span>
                  )}
                </td>
                <td className="mono">
                  {t.processInstanceId ? (
                    <Link
                      to="/instances/$id"
                      params={{ id: t.processInstanceId }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t.processInstanceId}
                    </Link>
                  ) : (
                    <span className="mute">—</span>
                  )}
                </td>
                <td className="mono">
                  {t.dueDate ? (
                    <span className="badge" data-tone={completed ? "neutral" : dueTone(t.dueDate)}>
                      <span className="dot" />
                      <span className="sr-only">Due: </span>
                      {fmtDue(t.dueDate)}
                    </span>
                  ) : (
                    <span className="mute">—</span>
                  )}
                </td>
                <td className="mono">
                  <span className="badge" data-tone={priTone(t.priority)}>
                    <span className="sr-only">Priority: </span>
                    {t.priority ?? 50}
                  </span>
                </td>
                {historic && (
                  <td className="mono mute">
                    {t.endTime ? fmtTime(t.endTime) : <span className="mute">open</span>}
                  </td>
                )}
                <td
                  // Capture the actually-clicked row's RowActionMenu trigger
                  // for focus-restore on modal close (Story 11.4).
                  onClickCapture={(e) => {
                    const target = e.target as HTMLElement | null;
                    const trigger = target?.closest(
                      '[data-testid="row-action-trigger"]',
                    ) as HTMLElement | null;
                    if (trigger) delegateTriggerRef.current = trigger;
                  }}
                >
                  {items.length > 0 && (
                    <RowActionMenu ariaLabel={`Actions for task ${t.name || t.id}`} items={items} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pager}
      <DelegateTaskModal
        task={delegateTarget}
        triggerRef={delegateTriggerRef}
        onClose={() => setDelegateTarget(null)}
        onSubmitted={() => {
          setDelegateTarget(null);
          void router.invalidate({ filter: (r) => r.routeId === "/tasks/" });
        }}
      />
    </PageChrome>
  );
}
