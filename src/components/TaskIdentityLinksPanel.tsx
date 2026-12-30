// SPDX-License-Identifier: Apache-2.0

/**
 * Task identity links panel: who is involved in one runtime task (assignee,
 * owner, candidate users and groups, participants, custom link types).
 *
 * Panel-as-sibling consumer (never extracted, Epic 12 retro R-2): owns its
 * own `useApi`, refresh affordance and count badge; refetches on a new
 * `taskId` or `reloadSignal`. Read-only view. Users link to /identity/users/$id and groups to
 * /identity/groups/$id.
 *
 * Status-aware error-probe (Epic 11 retro §4.4): 404 → [] → empty state;
 * other errors propagate to <ErrorBox>.
 */

import { Link } from "@tanstack/react-router";
import { api, FlowableError, type FlowableIdentityLink } from "../api";
import { Icon } from "../components";
import { EmptyState, getEmptyState } from "../lib/empty-states";
import { ErrorBox } from "../lib/error-box";
import { TableSkeleton } from "../lib/table-skeleton";
import { useApi } from "../lib/useApi";
import { EndpointCaption } from "./EndpointCaption";

// Well-known link types first, in the order an operator reads them; custom
// types sort after, alphabetically.
const TYPE_ORDER = ["assignee", "owner", "candidate", "participant", "starter"];

const typeRank = (type: string) => {
  const i = TYPE_ORDER.indexOf(type);
  return i === -1 ? TYPE_ORDER.length : i;
};

export const sortIdentityLinks = (links: FlowableIdentityLink[]): FlowableIdentityLink[] =>
  [...links].sort((a, b) => {
    const byType = typeRank(a.type) - typeRank(b.type);
    if (byType !== 0) return byType;
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    // Users before groups, then by id.
    const aKind = a.user ? 0 : 1;
    const bKind = b.user ? 0 : 1;
    if (aKind !== bKind) return aKind - bKind;
    return (a.user ?? a.group ?? "").localeCompare(b.user ?? b.group ?? "");
  });

export const fetchTaskIdentityLinks = async (taskId: string): Promise<FlowableIdentityLink[]> => {
  try {
    return sortIdentityLinks((await api.listTaskIdentityLinks(taskId)) ?? []);
  } catch (err) {
    if (err instanceof FlowableError && err.status === 404) return [];
    throw err;
  }
};

const typeTone = (type: string) => {
  if (type === "assignee") return "ok";
  if (type === "owner") return "info";
  if (type === "candidate") return "warn";
  return "neutral";
};

const linkKey = (l: FlowableIdentityLink) => `${l.type}:${l.user ? "u" : "g"}:${l.user ?? l.group}`;

interface Props {
  taskId: string;
  /** A new value refetches the links, e.g. the task object after a reload. */
  reloadSignal?: unknown;
}

export function TaskIdentityLinksPanel({ taskId, reloadSignal }: Props) {
  const links = useApi(() => fetchTaskIdentityLinks(taskId), [taskId, reloadSignal]);
  const list = links.data ?? [];

  return (
    <div className="panel stacked-panel" data-testid="task-identity-links-panel">
      <div className="panel-hd">
        <span className="panel-title">Identity links</span>
        <span className="badge hd-gap" data-tone="neutral">
          <span className="sr-only">Count: </span>
          {list.length}
        </span>
        <EndpointCaption>GET /runtime/tasks/{taskId}/identitylinks</EndpointCaption>
        <button
          type="button"
          className="icon-btn hd-gap"
          data-testid="task-identity-links-refresh"
          onClick={links.reload}
          disabled={links.loading}
          aria-label="Refresh identity links"
        >
          <Icon name="refresh" size={12} />
        </button>
      </div>
      <div className="panel-body">
        {links.loading && <TableSkeleton columns={3} rows={3} />}
        {links.error && <ErrorBox error={links.error} onRetry={links.reload} />}
        {!links.loading && !links.error && list.length === 0 && (
          <EmptyState entry={getEmptyState("taskIdentityLinks")} />
        )}
        {!links.loading && !links.error && list.length > 0 && (
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Kind</th>
                <th scope="col">Identity</th>
              </tr>
            </thead>
            <tbody>
              {list.map((l) => {
                const key = linkKey(l);
                return (
                  <tr
                    key={key}
                    data-testid={`task-identity-link-row-${key}`}
                    data-link-type={l.type}
                  >
                    <td>
                      <span className="badge" data-tone={typeTone(l.type)}>
                        {l.type}
                      </span>
                    </td>
                    <td className="mute">{l.user ? "User" : "Group"}</td>
                    <td>
                      {l.user ? (
                        <Link to="/identity/users/$id" params={{ id: l.user }} className="mono">
                          {l.user}
                        </Link>
                      ) : l.group ? (
                        <Link to="/identity/groups/$id" params={{ id: l.group }} className="mono">
                          {l.group}
                        </Link>
                      ) : (
                        <span className="mute">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
