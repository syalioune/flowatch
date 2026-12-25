// SPDX-License-Identifier: Apache-2.0

/**
 * Migrate-instance modal: move a running process instance to another
 * version of its process definition.
 *
 * Wire: POST /runtime/process-instances/{id}/migrate with a migration
 * document `{toProcessDefinitionId, activityMappings?}`. The engine maps
 * every active activity whose id also exists in the target definition on
 * its own; an explicit mapping is only needed for ids that changed.
 *
 * Current activities come from the runtime executions (GET
 * /runtime/executions?processInstanceId=…), the same state the migration
 * works on. Historic "unfinished" activity rows are not used: they can stay
 * open after earlier migrations or for scopes and would list stale entries.
 * Scope executions with active children (sub-process containers) and
 * waiting boundary events are left out; the engine carries them along.
 *
 * Flowable REST has no per-instance validate endpoint, and the engine
 * silently accepts mappings for ids that are not active. So the modal
 * validates client-side: it loads the target's BPMN XML, lists its flow
 * nodes and blocks Migrate while an active activity has no counterpart in
 * the target (neither same id nor an explicit mapping). If the target XML
 * cannot be loaded, the check is skipped and the engine decides.
 *
 * Retryable-creation shape (modal conventions): engine failure renders an
 * in-modal ErrorBox, the chosen target and mappings are preserved.
 */

import React from "react";
import {
  api,
  type FlowableExecution,
  type FlowableProcessDefinition,
  type FlowableProcessInstance,
  type ProcessInstanceMigrationDocument,
} from "../api";
import { Icon, toast } from "../components";
import { ErrorBox } from "./error-box";
import { useApi } from "./useApi";

const BPMN_MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const FLOW_NODE_RE =
  /(Task|^task|Event|Gateway|SubProcess|^subProcess|^callActivity|^transaction)$/;

export interface FlowNode {
  id: string;
  name?: string | undefined;
  type: string;
}

/** Flow nodes (tasks, events, gateways, sub-processes) of a BPMN XML. */
export const parseFlowNodes = (xml: string): FlowNode[] => {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) return [];
  const out: FlowNode[] = [];
  const all = doc.getElementsByTagNameNS(BPMN_MODEL_NS, "*");
  for (const el of Array.from(all)) {
    const id = el.getAttribute("id");
    if (!id || !FLOW_NODE_RE.test(el.localName)) continue;
    out.push({ id, name: el.getAttribute("name") ?? undefined, type: el.localName });
  }
  return out;
};

/**
 * Distinct ids of the activities the instance currently sits in, in
 * first-seen order. Leaves only: an execution whose children also carry an
 * activity is a scope (sub-process container) and is skipped. Boundary
 * events are skipped when the source model is known (they move with the
 * activity they are attached to).
 */
export const currentActivityIds = (
  executions: FlowableExecution[],
  sourceNodes: FlowNode[] | null,
): string[] => {
  const withActivity = executions.filter((e) => !!e.activityId);
  const scopeIds = new Set(withActivity.map((e) => e.parentId).filter(Boolean));
  const boundary = new Set(
    (sourceNodes ?? []).filter((n) => n.type === "boundaryEvent").map((n) => n.id),
  );
  const ids = withActivity
    .filter((e) => !scopeIds.has(e.id))
    .map((e) => e.activityId as string)
    .filter((id) => !boundary.has(id));
  return [...new Set(ids)];
};

/** Default target per active id: the same id if the target has it, else "". */
export const defaultMapping = (
  activeIds: string[],
  targetNodes: FlowNode[] | null,
): Record<string, string> => {
  const ids = new Set((targetNodes ?? []).map((n) => n.id));
  return Object.fromEntries(
    activeIds.map((from) => [from, targetNodes === null || ids.has(from) ? from : ""]),
  );
};

/**
 * Active ids that would have no place in the target. Empty when the target
 * nodes are unknown (XML not loadable): the engine is then the judge.
 */
export const unmappedActivities = (
  activeIds: string[],
  targetNodes: FlowNode[] | null,
  mapping: Record<string, string>,
): string[] => {
  if (targetNodes === null) return [];
  const ids = new Set(targetNodes.map((n) => n.id));
  return activeIds.filter((from) => !ids.has(mapping[from] ?? ""));
};

export const buildMigrationDocument = (
  toProcessDefinitionId: string,
  mapping: Record<string, string>,
): ProcessInstanceMigrationDocument => {
  const activityMappings = Object.entries(mapping)
    .filter(([from, to]) => to !== "" && to !== from)
    .map(([fromActivityId, toActivityId]) => ({ fromActivityId, toActivityId }));
  return activityMappings.length > 0
    ? { toProcessDefinitionId, activityMappings }
    : { toProcessDefinitionId };
};

const fetchVersions = async (
  instance: FlowableProcessInstance,
): Promise<FlowableProcessDefinition[]> => {
  const key = instance.processDefinitionKey;
  if (!key) {
    const current = await api.getProcessDefinition(instance.processDefinitionId);
    if (!current.key) throw new Error("Cannot resolve the process key of this instance.");
    return fetchVersions({ ...instance, processDefinitionKey: current.key });
  }
  const params: Record<string, string | number> = {
    key,
    sort: "version",
    order: "desc",
    size: 100,
  };
  if (instance.tenantId) params.tenantId = instance.tenantId;
  const page = await api.listProcessDefinitions(params);
  return page.data ?? [];
};

const EXECUTIONS_PAGE_SIZE = 500;

const fetchCurrentActivities = async (
  instance: FlowableProcessInstance,
): Promise<{ ids: string[]; sourceNodes: FlowNode[] | null }> => {
  const [page, sourceNodes] = await Promise.all([
    api.listExecutions({ processInstanceId: instance.id, size: EXECUTIONS_PAGE_SIZE }),
    fetchTargetNodes(instance.processDefinitionId),
  ]);
  const executions = page.data ?? [];
  // A truncated page would hide current activities from the mapping table and
  // the unmapped check, leaving Migrate enabled on an incomplete mapping.
  if ((page.total ?? executions.length) > executions.length) {
    throw new Error(
      `This instance has ${page.total} executions; only ${executions.length} could be loaded, so the migration cannot be validated safely.`,
    );
  }
  return { ids: currentActivityIds(executions, sourceNodes), sourceNodes };
};

const fetchTargetNodes = async (definitionId: string): Promise<FlowNode[] | null> => {
  if (!definitionId) return null;
  try {
    const nodes = parseFlowNodes(await api.getProcessDefinitionResource(definitionId));
    return nodes.length > 0 ? nodes : null;
  } catch {
    // No XML (404) or unparsable: skip the client-side check.
    return null;
  }
};

export interface MigrateInstanceModalProps {
  /** When null, the modal is closed. */
  instance: FlowableProcessInstance | null;
  onClose: () => void;
  /** Fired after the engine accepted the migration. */
  onMigrated: (toDefinition: FlowableProcessDefinition) => void;
  triggerRef?: React.RefObject<HTMLElement | null> | undefined;
}

export const MigrateInstanceModal: React.FC<MigrateInstanceModalProps> = ({
  instance,
  onClose,
  onMigrated,
  triggerRef,
}) => {
  if (!instance) return null;
  return (
    <MigrateInstanceDialog
      // Remount per instance so no state leaks between openings.
      key={instance.id}
      instance={instance}
      onClose={onClose}
      onMigrated={onMigrated}
      triggerRef={triggerRef}
    />
  );
};

function MigrateInstanceDialog({
  instance,
  onClose,
  onMigrated,
  triggerRef,
}: MigrateInstanceModalProps & { instance: FlowableProcessInstance }) {
  const versions = useApi<FlowableProcessDefinition[]>(
    () => fetchVersions(instance),
    [instance.id],
  );
  const active = useApi<{ ids: string[]; sourceNodes: FlowNode[] | null }>(
    () => fetchCurrentActivities(instance),
    [instance.id],
  );
  const [targetId, setTargetId] = React.useState("");
  const [mapping, setMapping] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<Error | null>(null);
  const [busy, setBusy] = React.useState(false);
  const selectRef = React.useRef<HTMLSelectElement | null>(null);

  const candidates = (versions.data ?? []).filter((d) => d.id !== instance.processDefinitionId);
  const current = (versions.data ?? []).find((d) => d.id === instance.processDefinitionId);

  // Preselect the newest version NEWER than the current one once the list
  // arrives. Never default to a downgrade: when the instance already runs the
  // newest version (or the current one is unknown) the operator must choose.
  React.useEffect(() => {
    const newer = current ? candidates.find((d) => d.version > current.version) : undefined;
    if (!targetId && newer) setTargetId(newer.id);
  }, [candidates, current, targetId]);

  const target = useApi<FlowNode[] | null>(() => fetchTargetNodes(targetId), [targetId]);
  const activeIds = React.useMemo(() => active.data?.ids ?? [], [active.data]);
  const sourceName = (id: string) => active.data?.sourceNodes?.find((n) => n.id === id)?.name;

  // Reset the mapping to its defaults whenever the target's nodes change.
  React.useEffect(() => {
    if (target.loading) return;
    setMapping(defaultMapping(activeIds, target.data ?? null));
  }, [target.data, target.loading, activeIds]);

  React.useEffect(() => {
    setTimeout(() => selectRef.current?.focus(), 0);
  }, []);

  const closeWithFocus = React.useCallback(() => {
    triggerRef?.current?.focus();
    onClose();
  }, [onClose, triggerRef]);

  React.useEffect(() => {
    if (busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeWithFocus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, closeWithFocus]);

  const targetNodes = target.loading ? null : (target.data ?? null);
  const missing = target.loading ? activeIds : unmappedActivities(activeIds, targetNodes, mapping);
  const loading = versions.loading || active.loading || target.loading;
  const canSubmit = !busy && !loading && !active.error && !!targetId && missing.length === 0;
  const targetDef = candidates.find((d) => d.id === targetId);

  const submit = async () => {
    if (!canSubmit || !targetDef) return;
    setError(null);
    setBusy(true);
    try {
      await api.migrateProcessInstance(instance.id, buildMigrationDocument(targetId, mapping));
      setBusy(false);
      toast({
        kind: "ok",
        text: `Migrated to version ${targetDef.version}`,
        sub: `instance ${instance.id}`,
        ttl: 4000,
      });
      onClose();
      onMigrated(targetDef);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setBusy(false);
    }
  };

  const nodeLabel = (n: FlowNode) => (n.name ? `${n.name} (${n.id})` : n.id);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop is mouse-dismissal; keyboard Escape handler lives on the document
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop is a decorative click target; the modal itself owns interactivity
    <div
      className="modal-back"
      data-testid="migrate-instance-modal"
      onClick={() => {
        if (!busy) closeWithFocus();
      }}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: stopPropagation only — no interactive role on the panel itself */}
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="migrate-instance-title"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 600 }}
      >
        <div className="modal-hd">
          <h3 id="migrate-instance-title">Migrate process instance</h3>
          <button
            type="button"
            className="icon-btn"
            onClick={closeWithFocus}
            disabled={busy}
            aria-label="Close migrate instance modal"
            style={{ marginLeft: "auto" }}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="modal-bd">
          <p className="mute" style={{ margin: "0 0 12px", fontSize: 12 }}>
            Instance <span className="mono">{instance.id}</span>
            {current && (
              <>
                {" "}
                runs on <strong>{current.name || current.key}</strong>{" "}
                <span className="mono">version {current.version}</span>
              </>
            )}
            .
          </p>

          {versions.error && <ErrorBox error={versions.error} onRetry={versions.reload} />}
          {!versions.loading && !versions.error && candidates.length === 0 && (
            <p data-testid="migrate-no-versions" style={{ fontSize: 12 }}>
              There is no other version of this process definition to migrate to. Deploy a new
              version first.
            </p>
          )}

          {candidates.length > 0 && (
            <>
              <label
                htmlFor="migrate-target"
                style={{ display: "block", marginBottom: 4, fontSize: 12 }}
              >
                Target version
              </label>
              <select
                ref={selectRef}
                id="migrate-target"
                data-testid="migrate-target"
                value={targetId}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setError(null);
                }}
                disabled={busy}
                style={{ width: "100%", marginBottom: 14 }}
              >
                {!targetId && <option value="">— choose a target version —</option>}
                {candidates.map((d) => (
                  <option key={d.id} value={d.id}>
                    v{d.version}
                    {current && d.version > current.version ? " (newer)" : ""}
                    {current && d.version < current.version ? " (older)" : ""}
                    {d.suspended ? " · suspended" : ""} — {d.id}
                  </option>
                ))}
              </select>

              <div style={{ fontSize: 12, marginBottom: 4 }}>Current activities</div>
              {active.error && <ErrorBox error={active.error} onRetry={active.reload} />}
              {loading && !active.error && (
                <p className="mute" style={{ fontSize: 12 }}>
                  Loading…
                </p>
              )}
              {!loading && !active.error && activeIds.length === 0 && (
                <p className="mute" style={{ fontSize: 12 }}>
                  The instance is not waiting in any activity: it is moved without activity
                  mappings.
                </p>
              )}
              {!loading && !active.error && activeIds.length > 0 && (
                <table className="tbl" data-testid="migrate-mapping-table">
                  <thead>
                    <tr>
                      <th scope="col">Current activity</th>
                      <th scope="col">Target activity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeIds.map((from) => {
                      const unmapped = missing.includes(from);
                      return (
                        <tr key={from} data-testid={`migrate-mapping-row-${from}`}>
                          <td>
                            {sourceName(from) && <div>{sourceName(from)}</div>}
                            <div className="mono mute" style={{ fontSize: 11 }}>
                              {from}
                            </div>
                          </td>
                          <td>
                            {targetNodes ? (
                              <select
                                aria-label={`Target activity for ${from}`}
                                data-testid={`migrate-mapping-${from}`}
                                value={mapping[from] ?? ""}
                                onChange={(e) =>
                                  setMapping((m) => ({ ...m, [from]: e.target.value }))
                                }
                                disabled={busy}
                                style={{
                                  width: "100%",
                                  borderColor: unmapped ? "var(--bad)" : undefined,
                                }}
                              >
                                <option value="">— choose a target activity —</option>
                                {targetNodes.map((n) => (
                                  <option key={n.id} value={n.id}>
                                    {nodeLabel(n)}
                                    {n.id === from ? " · same id" : ""}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="mute" style={{ fontSize: 12 }}>
                                same id (target diagram not available, engine decides)
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {!loading && missing.length > 0 && (
                <p
                  data-testid="migrate-unmapped"
                  style={{ margin: "8px 0 0", fontSize: 12, color: "var(--bad)" }}
                >
                  {missing.join(", ")} {missing.length === 1 ? "does" : "do"} not exist in the
                  target version. Choose a target activity.
                </p>
              )}
            </>
          )}

          {error && (
            <div style={{ marginTop: 12 }}>
              <ErrorBox error={error} />
            </div>
          )}
        </div>
        <div className="modal-ft">
          <button type="button" className="btn" onClick={closeWithFocus} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            data-variant="primary"
            data-testid="migrate-instance-submit"
            onClick={submit}
            disabled={!canSubmit}
          >
            {busy ? "Migrating…" : "Migrate"}
          </button>
        </div>
      </div>
    </div>
  );
}
