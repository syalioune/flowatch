// SPDX-License-Identifier: Apache-2.0

/**
 * Instance jobs panel: every job that belongs to one process instance.
 *
 * Panel-as-sibling consumer (never extracted, Epic 12 retro R-2). Flowable
 * keeps jobs in four separate namespaces, so the panel queries all four
 * with `processInstanceId` in parallel and merges them into one table with a
 * Kind column:
 *
 *   - executable  GET /management/jobs
 *   - timer       GET /management/timer-jobs
 *   - suspended   GET /management/suspended-jobs
 *   - deadletter  GET /management/deadletter-jobs
 *
 * Row actions mirror the /jobs screen and branch on the row's kind, because
 * a job id only resolves inside its own namespace: Execute now (executable,
 * timer), Reschedule (timer), Move to executable (dead-letter), View
 * stacktrace (any kind except suspended, when an exception is recorded).
 * Suspended jobs are read-only — they resume together with the instance.
 *
 * Status-aware error-probe (Epic 11 retro §4.4): a 404 from one namespace
 * counts as "no jobs there"; any other error propagates to <ErrorBox>.
 */

import React from "react";
import { api, FlowableError, type FlowableJob, type FlowablePage } from "../api";
import { fmtDue, Icon, toast } from "../components";
import { EmptyState, getEmptyState } from "../lib/empty-states";
import { ErrorBox } from "../lib/error-box";
import { NAV_INVALIDATE_COUNTS } from "../lib/nav-events";
import { RescheduleTimerModal } from "../lib/reschedule-timer-modal";
import { type RowActionItem, RowActionMenu } from "../lib/row-action-menu";
import { TableSkeleton } from "../lib/table-skeleton";
import { useApi } from "../lib/useApi";
import { JobStacktracePanel } from "./JobStacktracePanel";

export type InstanceJobKind = "executable" | "timer" | "suspended" | "deadletter";

// Engine-returned fields not on the typed FlowableJob DTO (same Loose<T>
// cast as the /jobs route's JobWide).
type JobWide = FlowableJob & {
  elementId?: string;
  elementName?: string;
  createTime?: string;
};

export type InstanceJob = JobWide & { kind: InstanceJobKind };

const PAGE_SIZE = 100;

const KIND_ORDER: InstanceJobKind[] = ["deadletter", "executable", "timer", "suspended"];

const KIND_LABEL: Record<InstanceJobKind, string> = {
  executable: "Job",
  timer: "Timer",
  suspended: "Suspended",
  deadletter: "Dead-letter",
};

const KIND_TONE: Record<InstanceJobKind, string> = {
  executable: "ok",
  timer: "mute",
  suspended: "warn",
  deadletter: "bad",
};

const orEmpty = async (p: Promise<FlowablePage<FlowableJob>>): Promise<FlowableJob[]> => {
  try {
    const page = await p;
    return page.data ?? [];
  } catch (err) {
    if (err instanceof FlowableError && err.status === 404) return [];
    throw err;
  }
};

export const fetchInstanceJobs = async (instanceId: string): Promise<InstanceJob[]> => {
  const params = { processInstanceId: instanceId, size: PAGE_SIZE };
  const [executable, timer, suspended, deadletter] = await Promise.all([
    orEmpty(api.listJobs(params)),
    orEmpty(api.listTimerJobs(params)),
    orEmpty(api.listSuspendedJobs(params)),
    orEmpty(api.listDeadLetterJobs(params)),
  ]);
  const tag = (kind: InstanceJobKind) => (list: FlowableJob[]) =>
    list.map((j) => ({ ...(j as JobWide), kind }));
  const byKind: Record<InstanceJobKind, InstanceJob[]> = {
    executable: tag("executable")(executable),
    timer: tag("timer")(timer),
    suspended: tag("suspended")(suspended),
    deadletter: tag("deadletter")(deadletter),
  };
  // Failing work first: dead-letter, then executable, timers, suspended.
  return KIND_ORDER.flatMap((k) => byKind[k]);
};

interface Props {
  instanceId: string;
}

export function InstanceJobsPanel({ instanceId }: Props) {
  const jobs = useApi<InstanceJob[]>(() => fetchInstanceJobs(instanceId), [instanceId]);
  const list = jobs.data ?? [];
  const failing = list.filter((j) => j.kind === "deadletter" || !!j.exceptionMessage).length;
  const capHit = (["executable", "timer", "suspended", "deadletter"] as const).some(
    (k) => list.filter((j) => j.kind === k).length === PAGE_SIZE,
  );

  // Optimistic busy-Set archetype (see /jobs route): add on dispatch,
  // delete on settle; the reload reconciles with engine truth.
  const [busy, setBusy] = React.useState<Set<string>>(new Set());
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = React.useState<FlowableJob | null>(null);
  const rescheduleTriggerRef = React.useRef<HTMLElement | null>(null);

  const rowKey = (j: InstanceJob) => `${j.kind}:${j.id}`;

  const run = async (
    j: InstanceJob,
    action: () => Promise<unknown>,
    okText: string,
    errText: string,
  ) => {
    const key = rowKey(j);
    setBusy((s) => new Set(s).add(key));
    try {
      await action();
      toast({ kind: "ok", text: `${okText}: ${j.id}`, ttl: 3000 });
      window.dispatchEvent(new CustomEvent(NAV_INVALIDATE_COUNTS));
    } catch (err) {
      toast({
        kind: "err",
        text: errText,
        sub: (err as Error)?.message ?? String(err),
        ttl: 8000,
      });
    } finally {
      setBusy((s) => {
        const copy = new Set(s);
        copy.delete(key);
        return copy;
      });
      if (expanded === key) setExpanded(null);
      jobs.reload();
    }
  };

  const itemsFor = (j: InstanceJob): RowActionItem[] => {
    const isBusy = busy.has(rowKey(j));
    return [
      (j.kind === "executable" || j.kind === "timer") && {
        label: "Execute now",
        disabled: isBusy,
        onSelect: () =>
          run(
            j,
            () => (j.kind === "timer" ? api.executeTimerJob(j.id) : api.executeJob(j.id)),
            "Executed",
            "Execute failed",
          ),
      },
      j.kind === "timer" && {
        label: "Reschedule…",
        disabled: isBusy,
        onSelect: () => setRescheduleTarget(j),
      },
      j.kind === "deadletter" && {
        label: "Move to executable",
        disabled: isBusy,
        onSelect: () =>
          run(j, () => api.moveDeadLetterJob(j.id), "Moved to executable", "Move failed"),
      },
      j.kind !== "suspended" &&
        !!j.exceptionMessage && {
          label: "View stacktrace",
          onSelect: () => setExpanded((prev) => (prev === rowKey(j) ? null : rowKey(j))),
        },
    ].filter(Boolean) as RowActionItem[];
  };

  return (
    <div className="panel" data-testid="instance-jobs-panel" style={{ marginTop: 18 }}>
      <div className="panel-hd">
        <span className="panel-title">Jobs</span>
        {jobs.data && (
          <span
            className="badge"
            data-tone={failing > 0 ? "bad" : list.length > 0 ? "ok" : "mute"}
            style={{ marginLeft: 8 }}
          >
            <span className="sr-only">Count: </span>
            {list.length}
          </span>
        )}
        <span
          className="mono mute"
          style={{ marginLeft: "auto", fontSize: 10, color: "var(--fg-mute)" }}
        >
          GET /management/{"{jobs,timer-jobs,suspended-jobs,deadletter-jobs}"}?processInstanceId=
          {instanceId}
        </span>
        <button
          type="button"
          className="icon-btn"
          data-testid="instance-jobs-refresh"
          onClick={jobs.reload}
          disabled={jobs.loading}
          aria-label="Refresh jobs"
          style={{ marginLeft: 8 }}
        >
          <Icon name="refresh" size={12} />
        </button>
      </div>
      <div className="panel-body">
        {jobs.loading && <TableSkeleton columns={6} rows={3} />}
        {jobs.error && <ErrorBox error={jobs.error} onRetry={jobs.reload} />}
        {!jobs.loading && !jobs.error && list.length === 0 && (
          <EmptyState entry={getEmptyState("instanceJobs")} />
        )}
        {!jobs.loading && !jobs.error && list.length > 0 && (
          <>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Job</th>
                  <th scope="col">Element</th>
                  <th scope="col">Due</th>
                  <th scope="col">Retries</th>
                  <th scope="col">Exception</th>
                  <th scope="col"></th>
                </tr>
              </thead>
              <tbody>
                {list.map((j) => {
                  const key = rowKey(j);
                  const isBusy = busy.has(key);
                  const items = itemsFor(j);
                  return (
                    <React.Fragment key={key}>
                      <tr
                        data-testid={`instance-job-row-${j.id}`}
                        data-job-kind={j.kind}
                        data-busy={isBusy ? "1" : undefined}
                        style={isBusy ? { opacity: 0.6 } : undefined}
                      >
                        <td>
                          <span className="badge" data-tone={KIND_TONE[j.kind]}>
                            <span className="sr-only">Job kind: </span>
                            {KIND_LABEL[j.kind]}
                          </span>
                        </td>
                        <td className="mono">{j.id}</td>
                        <td className="mono mute">{j.elementName || j.elementId || "—"}</td>
                        <td className="mute mono">{j.dueDate ? fmtDue(j.dueDate) : "—"}</td>
                        <td className="mono">
                          <span
                            className="badge"
                            data-tone={j.retries === 0 ? "bad" : j.retries === 1 ? "warn" : "ok"}
                          >
                            <span className="sr-only">Retries remaining: </span>
                            {j.retries}
                          </span>
                        </td>
                        <td className="mono">
                          {j.exceptionMessage ? (
                            <span
                              className="badge"
                              data-tone="bad"
                              style={{
                                maxWidth: 240,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                              title={j.exceptionMessage}
                            >
                              <span className="sr-only">Error: </span>
                              {j.exceptionMessage}
                            </span>
                          ) : (
                            <span className="mute">—</span>
                          )}
                        </td>
                        <td
                          // Capture the clicked row's menu trigger for
                          // focus-restore when the Reschedule modal closes.
                          onClickCapture={(e) => {
                            const target = e.target as HTMLElement | null;
                            const trigger = target?.closest(
                              '[data-testid="row-action-trigger"]',
                            ) as HTMLElement | null;
                            if (trigger) rescheduleTriggerRef.current = trigger;
                          }}
                        >
                          {items.length > 0 && (
                            <RowActionMenu ariaLabel={`Actions for job ${j.id}`} items={items} />
                          )}
                        </td>
                      </tr>
                      {expanded === key && j.kind !== "suspended" && (
                        <tr data-stacktrace-row-for={j.id}>
                          <td colSpan={7} style={{ padding: 0 }}>
                            <JobStacktracePanel
                              jobId={j.id}
                              jobType={j.kind}
                              onClose={() => setExpanded(null)}
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            {capHit && (
              <div
                className="mute"
                data-testid="instance-jobs-cap-note"
                style={{ fontSize: 11, padding: "8px 0", textAlign: "center" }}
              >
                Showing at most {PAGE_SIZE} jobs per kind.
              </div>
            )}
          </>
        )}
      </div>
      <RescheduleTimerModal
        job={rescheduleTarget}
        triggerRef={rescheduleTriggerRef}
        onClose={() => setRescheduleTarget(null)}
        onSubmitted={() => {
          setRescheduleTarget(null);
          jobs.reload();
        }}
      />
    </div>
  );
}
