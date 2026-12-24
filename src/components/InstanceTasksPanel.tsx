// SPDX-License-Identifier: Apache-2.0

/**
 * Instance tasks panel: every user task of one process instance, open and
 * completed, in creation order.
 *
 * Panel-as-sibling consumer (never extracted, Epic 12 retro R-2). One call
 * to GET /history/historic-task-instances?processInstanceId=… returns both
 * open tasks (no endTime) and completed ones, so the panel needs no second
 * runtime fetch. Open tasks link to /tasks/$id (claim / complete / form);
 * completed tasks have no runtime detail page and render as plain text.
 *
 * Status-aware error-probe (Epic 11 retro §4.4): 404 → null → empty state;
 * other errors propagate to <ErrorBox>.
 */

import { Link } from "@tanstack/react-router";
import { api, FlowableError, type FlowableHistoricTask } from "../api";
import { fmtDue, fmtMs, fmtTime, Icon } from "../components";
import { EmptyState, getEmptyState } from "../lib/empty-states";
import { ErrorBox } from "../lib/error-box";
import { TableSkeleton } from "../lib/table-skeleton";
import { useApi } from "../lib/useApi";

// Engine-returned historic-task fields not on the typed DTO.
type TaskWide = FlowableHistoricTask & {
  startTime?: string;
  taskDefinitionKey?: string;
  deleteReason?: string;
};

const PAGE_SIZE = 200;
// Safety cap on pages walked per instance (PAGE_SIZE × MAX_PAGES tasks).
const MAX_PAGES = 25;

export const fetchInstanceTasksOrNull = async (
  instanceId: string,
): Promise<FlowableHistoricTask[] | null> => {
  try {
    // Walk every page: the "open / N" badge must not undercount open tasks
    // created after the first PAGE_SIZE historic rows.
    const all: FlowableHistoricTask[] = [];
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await api.listHistoricTasks({
        processInstanceId: instanceId,
        size: PAGE_SIZE,
        start: all.length,
        sort: "startTime",
        order: "asc",
      });
      const rows = page.data ?? [];
      all.push(...rows);
      if (rows.length < PAGE_SIZE || all.length >= (page.total ?? 0)) break;
    }
    return all;
  } catch (err) {
    if (err instanceof FlowableError && err.status === 404) return null;
    throw err;
  }
};

interface Props {
  instanceId: string;
}

export function InstanceTasksPanel({ instanceId }: Props) {
  const tasks = useApi<FlowableHistoricTask[] | null>(
    () => fetchInstanceTasksOrNull(instanceId),
    [instanceId],
  );
  const list = (tasks.data ?? []) as TaskWide[];
  const openCount = list.filter((t) => !t.endTime).length;

  return (
    <div className="panel" data-testid="instance-tasks-panel" style={{ marginTop: 18 }}>
      <div className="panel-hd">
        <span className="panel-title">Tasks</span>
        {tasks.data && (
          <span
            className="badge"
            data-tone={openCount > 0 ? "ok" : "mute"}
            style={{ marginLeft: 8 }}
          >
            <span className="sr-only">Open tasks: </span>
            {openCount} open / {list.length}
          </span>
        )}
        <span
          className="mono mute"
          style={{ marginLeft: "auto", fontSize: 10, color: "var(--fg-mute)" }}
        >
          GET /history/historic-task-instances?processInstanceId={instanceId}
        </span>
        <button
          type="button"
          className="icon-btn"
          data-testid="instance-tasks-refresh"
          onClick={tasks.reload}
          disabled={tasks.loading}
          aria-label="Refresh tasks"
          style={{ marginLeft: 8 }}
        >
          <Icon name="refresh" size={12} />
        </button>
      </div>
      <div className="panel-body">
        {tasks.loading && <TableSkeleton columns={6} rows={3} />}
        {tasks.error && <ErrorBox error={tasks.error} onRetry={tasks.reload} />}
        {!tasks.loading && !tasks.error && list.length === 0 && (
          <EmptyState entry={getEmptyState("instanceTasks")} />
        )}
        {!tasks.loading && !tasks.error && list.length > 0 && (
          <>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Status</th>
                  <th scope="col">Assignee</th>
                  <th scope="col">Created</th>
                  <th scope="col">Due</th>
                  <th scope="col">Duration</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => {
                  const open = !t.endTime;
                  const label = t.name || t.taskDefinitionKey || t.id;
                  return (
                    <tr
                      key={t.id}
                      data-testid={`instance-task-row-${t.id}`}
                      data-task-open={open ? "1" : "0"}
                    >
                      <td>
                        {open ? (
                          <Link to="/tasks/$id" params={{ id: t.id }}>
                            {label}
                          </Link>
                        ) : (
                          <span>{label}</span>
                        )}
                        <div className="mono mute" style={{ fontSize: 11 }}>
                          {t.taskDefinitionKey ? `${t.taskDefinitionKey} · ` : ""}
                          {t.id}
                        </div>
                      </td>
                      <td>
                        {open ? (
                          <span className="badge" data-tone="ok">
                            Open
                          </span>
                        ) : (
                          <span
                            className="badge"
                            data-tone="mute"
                            title={t.deleteReason || undefined}
                          >
                            {t.deleteReason ? "Ended" : "Completed"}
                          </span>
                        )}
                      </td>
                      <td className="mono">{t.assignee || <span className="mute">—</span>}</td>
                      <td className="mute mono">{fmtTime(t.startTime ?? t.createTime)}</td>
                      <td className="mute mono">{t.dueDate ? fmtDue(t.dueDate) : "—"}</td>
                      <td className="mute mono">{open ? "—" : fmtMs(t.durationInMillis)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.length === PAGE_SIZE && (
              <div
                className="mute"
                data-testid="instance-tasks-cap-note"
                style={{ fontSize: 11, padding: "8px 0", textAlign: "center" }}
              >
                Showing the first {PAGE_SIZE} tasks.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
