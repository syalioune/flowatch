// SPDX-License-Identifier: Apache-2.0

/**
 * Advanced filters for /tasks. Quick: Task ID, Process instance ID, Business
 * key, Process definition, Assignee (+ Status). Advanced: the remaining task
 * query properties. Status picks the endpoint (open/active/suspended →
 * POST /query/tasks; completed/all → POST /query/historic-task-instances).
 * Variable conditions can target process OR task-local variables.
 */

import type React from "react";
import { api } from "../../api";
import { taskChips } from "../../lib/filters/active-filters";
import type { EngineCapabilities } from "../../lib/filters/engine-capabilities";
import {
  buildAnyTaskQuery,
  emptyTaskFilters,
  engineNote,
  type FilterIssue,
  type TaskAssigneeMode,
  type TaskFilters,
  type TaskStatus,
  taskTarget,
  unavailableTextFields,
  wildcardHint,
} from "../../lib/filters/query-builders";
import { useServerSideFilters } from "../../lib/filters/use-server-side-filters";
import { AdvancedFilterPanel } from "./AdvancedFilterPanel";
import { FilterField, FilterRange } from "./FilterField";
import { ProcessDefinitionSelector } from "./ProcessDefinitionSelector";
import { VariableFilterBuilder } from "./VariableFilterBuilder";

export const TASK_STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: "open", label: "Open (active + suspended)" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "completed", label: "Completed (history)" },
  { value: "all", label: "All incl. completed (history)" },
];

/** One-click statuses of the filter bar; the panel's select offers the rest. */
const BAR_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
];

export function taskDraftIssues(
  f: TaskFilters,
  caps: EngineCapabilities,
  assigneeMode: TaskAssigneeMode,
  username: string,
): FilterIssue[] {
  const r = buildAnyTaskQuery(f, {
    caps,
    page: 1,
    size: 1,
    sort: "",
    order: "desc",
    connectionTenantId: api.config().tenantId ?? "",
    assigneeMode,
    username,
  });
  return r.ok ? [] : r.issues;
}

export interface TaskFilterPanelProps {
  caps: EngineCapabilities;
  total: number | null;
  loading?: boolean | undefined;
  assigneeMode: TaskAssigneeMode;
  username: string;
  reload: () => void;
}

export const TaskFilterPanel: React.FC<TaskFilterPanelProps> = ({
  caps,
  total,
  loading,
  assigneeMode,
  username,
  reload,
}) => {
  const f = useServerSideFilters<TaskFilters>({
    page: "tasks",
    empty: emptyTaskFilters,
    describe: taskChips,
    reload,
  });
  const d = f.draft;
  const target = taskTarget(d.status);
  const issues = taskDraftIssues(d, caps, assigneeMode, username);
  const bad = (field: string) => issues.some((i) => i.field === field);
  const na = unavailableTextFields("tasks", target, caps);
  const set =
    <K extends keyof TaskFilters>(key: K) =>
    (v: TaskFilters[K]) =>
      f.setDraft((prev) => ({ ...prev, [key]: v }));
  const text = (
    key: keyof TaskFilters & string,
    label: string,
    opts: { placeholder?: string; disabledReason?: string | null } = {},
  ) => (
    <FilterField
      id={`task-f-${key}`}
      label={label}
      value={d[key] as string}
      onChange={set(key) as (v: string) => void}
      placeholder={opts.placeholder}
      hint={wildcardHint("tasks", key, target, caps)}
      disabledReason={opts.disabledReason ?? na[key]}
      invalid={bad(key)}
      testId={`filter-${key}`}
    />
  );
  const connTenant = api.config().tenantId ?? "";
  const assigneeLocked =
    assigneeMode !== "all" && !d.assignee.trim()
      ? `Set by the "${assigneeMode === "me" ? "Mine" : "Unassigned"}" quick filter — choose "All" to filter by assignee.`
      : null;

  const quick: React.ReactNode = (
    <>
      {text("taskId", "Task ID")}
      {text("processInstanceId", "Process instance ID")}
      {text("businessKey", "Business key", { placeholder: "e.g. 123456 or %123%" })}
      <ProcessDefinitionSelector
        id="task-f-definition"
        value={{ key: d.processDefinitionKey, id: d.processDefinitionId }}
        onChange={(v) =>
          f.setDraft((p) => ({ ...p, processDefinitionKey: v.key, processDefinitionId: v.id }))
        }
        tenantId={d.tenantId.trim() || connTenant}
      />
      {text("assignee", "Assignee", { disabledReason: assigneeLocked })}
      <FilterField
        id="task-f-status"
        label="Status"
        value={d.status}
        onChange={(v) => f.setDraft((p) => ({ ...p, status: v as TaskStatus }))}
        options={TASK_STATUS_OPTIONS}
        invalid={bad("status") || bad("assigneeMode")}
        testId="filter-status"
      />
    </>
  );

  const advanced: React.ReactNode = (
    <>
      {text("name", "Task name")}
      {text("taskDefinitionKey", "Task definition key")}
      {text("processDefinitionKey", "Definition key (all versions)")}
      {text("processDefinitionId", "Definition ID (one version)")}
      {text("processDefinitionName", "Definition name")}
      {text("candidateUser", "Candidate user")}
      {text("candidateGroup", "Candidate group")}
      {text("owner", "Owner")}
      <FilterField
        id="task-f-tenantId"
        label="Tenant ID"
        value={d.tenantId}
        onChange={set("tenantId")}
        placeholder={connTenant ? `connection: ${connTenant}` : "any"}
        hint={connTenant ? "Blank uses the active connection tenant" : null}
        testId="filter-tenantId"
      />
      <FilterRange
        idPrefix="task-f-priority"
        label="Priority"
        type="number"
        from={d.priorityMin}
        to={d.priorityMax}
        onFrom={set("priorityMin")}
        onTo={set("priorityMax")}
        invalidFrom={bad("priorityMin")}
        invalidTo={bad("priorityMax")}
      />
      <FilterRange
        idPrefix="task-f-created"
        label="Created date"
        from={d.createdAfter}
        to={d.createdBefore}
        onFrom={set("createdAfter")}
        onTo={set("createdBefore")}
        invalidFrom={bad("createdAfter")}
        invalidTo={bad("createdBefore")}
        hint="Local time"
      />
      <FilterRange
        idPrefix="task-f-due"
        label="Due date"
        from={d.dueAfter}
        to={d.dueBefore}
        onFrom={set("dueAfter")}
        onTo={set("dueBefore")}
        invalidFrom={bad("dueAfter")}
        invalidTo={bad("dueBefore")}
        hint="Local time"
      />
    </>
  );

  return (
    <AdvancedFilterPanel
      idPrefix="tasks"
      open={f.panelOpen}
      onOpenChange={f.setPanelOpen}
      advancedOpen={f.advancedOpen}
      onAdvancedOpenChange={f.setAdvancedOpen}
      chips={f.chips}
      status={{
        value: f.applied.status,
        options: BAR_STATUSES,
        issuesFor: (s) =>
          taskDraftIssues({ ...f.applied, status: s as TaskStatus }, caps, assigneeMode, username),
        onSwitch: (s) => f.switchStatus(s as TaskStatus),
      }}
      onRemoveChip={f.removeChip}
      total={total}
      loading={loading}
      issues={issues}
      dirty={f.dirty}
      onApply={f.apply}
      onReset={f.reset}
      quick={quick}
      advanced={advanced}
      variables={
        <VariableFilterBuilder
          conditions={d.variables}
          target={target}
          onChange={set("variables")}
          issues={issues}
        />
      }
      note={`${engineNote(caps)} · filtered server-side`}
    />
  );
};
