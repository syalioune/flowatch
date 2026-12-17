// SPDX-License-Identifier: Apache-2.0

/**
 * Applied filters → removable chips + active-filter count. Pure helpers so
 * the chip list, the "Filters (N)" badge and "reset one" share one source.
 */

import type { InstanceFilters, TaskFilters } from "./query-builders";
import { isVariableConditionTouched, OPERATOR_SYMBOL, type VariableCondition } from "./variables";

export interface FilterChip {
  /** Field key, or `variables.<id>` for a variable condition. */
  key: string;
  label: string;
  value: string;
}

type FieldDef<T> = { key: keyof T & string; label: string; kind?: "date" };

export const INSTANCE_FIELD_LABELS: FieldDef<InstanceFilters>[] = [
  { key: "processInstanceId", label: "Instance ID" },
  { key: "businessKey", label: "Business key" },
  { key: "processDefinitionKey", label: "Definition key" },
  { key: "processDefinitionId", label: "Definition ID" },
  { key: "processDefinitionName", label: "Definition name" },
  { key: "processInstanceName", label: "Instance name" },
  { key: "startedBy", label: "Started by" },
  { key: "startedAfter", label: "Started from", kind: "date" },
  { key: "startedBefore", label: "Started to", kind: "date" },
  { key: "finishedAfter", label: "Ended from", kind: "date" },
  { key: "finishedBefore", label: "Ended to", kind: "date" },
  { key: "tenantId", label: "Tenant" },
];

export const TASK_FIELD_LABELS: FieldDef<TaskFilters>[] = [
  { key: "taskId", label: "Task ID" },
  { key: "name", label: "Task name" },
  { key: "taskDefinitionKey", label: "Task key" },
  { key: "processInstanceId", label: "Instance ID" },
  { key: "businessKey", label: "Business key" },
  { key: "processDefinitionKey", label: "Definition key" },
  { key: "processDefinitionId", label: "Definition ID" },
  { key: "processDefinitionName", label: "Definition name" },
  { key: "assignee", label: "Assignee" },
  { key: "candidateUser", label: "Candidate user" },
  { key: "candidateGroup", label: "Candidate group" },
  { key: "owner", label: "Owner" },
  { key: "priorityMin", label: "Priority ≥" },
  { key: "priorityMax", label: "Priority ≤" },
  { key: "createdAfter", label: "Created from", kind: "date" },
  { key: "createdBefore", label: "Created to", kind: "date" },
  { key: "dueAfter", label: "Due from", kind: "date" },
  { key: "dueBefore", label: "Due to", kind: "date" },
  { key: "tenantId", label: "Tenant" },
];

const INSTANCE_STATUS_LABEL: Record<InstanceFilters["status"], string> = {
  running: "Running",
  active: "Active",
  suspended: "Suspended",
  completed: "Completed",
  all: "All (incl. completed)",
};

const TASK_STATUS_LABEL: Record<TaskFilters["status"], string> = {
  open: "Open",
  active: "Active",
  suspended: "Suspended",
  completed: "Completed",
  all: "All (incl. completed)",
};

export const instanceStatusLabel = (s: InstanceFilters["status"]) => INSTANCE_STATUS_LABEL[s];
export const taskStatusLabel = (s: TaskFilters["status"]) => TASK_STATUS_LABEL[s];

const fmtDate = (raw: string) => raw.replace("T", " ");

function variableChip(c: VariableCondition): FilterChip {
  const scope = c.scope === "task" ? "task var" : "var";
  return {
    key: `variables.${c.id}`,
    label: `${scope} ${c.name.trim() || "?"}`,
    value: `${OPERATOR_SYMBOL[c.operator]} ${c.value} (${c.type})`,
  };
}

function chipsFor<T extends { variables: VariableCondition[] }>(
  f: T,
  fields: FieldDef<T>[],
  status: { key: string; value: string; isDefault: boolean },
): FilterChip[] {
  const out: FilterChip[] = [];
  if (!status.isDefault) out.push({ key: "status", label: "Status", value: status.value });
  for (const d of fields) {
    const v = String(f[d.key] ?? "").trim();
    if (!v) continue;
    out.push({ key: d.key, label: d.label, value: d.kind === "date" ? fmtDate(v) : v });
  }
  for (const c of f.variables) if (isVariableConditionTouched(c)) out.push(variableChip(c));
  return out;
}

export const instanceChips = (f: InstanceFilters): FilterChip[] =>
  chipsFor(f, INSTANCE_FIELD_LABELS, {
    key: "status",
    value: INSTANCE_STATUS_LABEL[f.status],
    isDefault: f.status === "running",
  });

export const taskChips = (f: TaskFilters): FilterChip[] =>
  chipsFor(f, TASK_FIELD_LABELS, {
    key: "status",
    value: TASK_STATUS_LABEL[f.status],
    isDefault: f.status === "open",
  });

/** Remove one chip's filter (returns a new object). */
export function removeFilterChip<T extends { variables: VariableCondition[]; status: string }>(
  f: T,
  key: string,
  empty: () => T,
): T {
  if (key.startsWith("variables.")) {
    const id = key.slice("variables.".length);
    return { ...f, variables: f.variables.filter((c) => c.id !== id) };
  }
  const blank = empty() as Record<string, unknown>;
  return { ...f, [key]: blank[key] };
}
