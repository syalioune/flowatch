// SPDX-License-Identifier: Apache-2.0

/**
 * Advanced filters for /instances. Quick: Instance ID, Business key, Process
 * definition. Advanced: everything else the four instance query endpoints
 * support. Status picks the endpoint (running/active/suspended → runtime,
 * completed/all → history).
 */

import type React from "react";
import { api } from "../../api";
import { instanceChips } from "../../lib/filters/active-filters";
import type { EngineCapabilities } from "../../lib/filters/engine-capabilities";
import {
  buildInstanceQuery,
  emptyInstanceFilters,
  engineNote,
  type FilterIssue,
  type InstanceFilters,
  type InstanceStatus,
  instanceTarget,
  unavailableTextFields,
  wildcardHint,
} from "../../lib/filters/query-builders";
import { useServerSideFilters } from "../../lib/filters/use-server-side-filters";
import { AdvancedFilterPanel } from "./AdvancedFilterPanel";
import { FilterField, FilterRange } from "./FilterField";
import { ProcessDefinitionSelector } from "./ProcessDefinitionSelector";
import { VariableFilterBuilder } from "./VariableFilterBuilder";

export const INSTANCE_STATUS_OPTIONS: { value: InstanceStatus; label: string }[] = [
  { value: "running", label: "Running (active + suspended)" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "completed", label: "Completed (history)" },
  { value: "all", label: "All incl. completed (history)" },
];

/** One-click statuses of the filter bar; the panel's select offers the rest. */
const BAR_STATUSES: { value: InstanceStatus; label: string }[] = [
  { value: "running", label: "Running" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
];

/** Validate a draft with the same builder the loader uses (sort excluded). */
export function draftIssues(f: InstanceFilters, caps: EngineCapabilities): FilterIssue[] {
  const r = buildInstanceQuery(f, {
    caps,
    page: 1,
    size: 1,
    sort: "",
    order: "desc",
    connectionTenantId: api.config().tenantId ?? "",
  });
  return r.ok ? [] : r.issues;
}

export interface InstanceFilterPanelProps {
  caps: EngineCapabilities;
  total: number | null;
  loading?: boolean | undefined;
  /** Re-query from page 1 (route-owned). */
  reload: () => void;
}

export const InstanceFilterPanel: React.FC<InstanceFilterPanelProps> = ({
  caps,
  total,
  loading,
  reload,
}) => {
  const f = useServerSideFilters<InstanceFilters>({
    page: "instances",
    empty: emptyInstanceFilters,
    describe: instanceChips,
    reload,
  });
  const d = f.draft;
  const target = instanceTarget(d.status);
  const issues = draftIssues(d, caps);
  const bad = (field: string) => issues.some((i) => i.field === field);
  const na = unavailableTextFields("instances", target, caps);
  const set =
    <K extends keyof InstanceFilters>(key: K) =>
    (v: InstanceFilters[K]) =>
      f.setDraft((prev) => ({ ...prev, [key]: v }));
  const text = (key: keyof InstanceFilters & string, label: string, placeholder?: string) => (
    <FilterField
      id={`inst-f-${key}`}
      label={label}
      value={d[key] as string}
      onChange={set(key) as (v: string) => void}
      placeholder={placeholder}
      hint={wildcardHint("instances", key, target, caps)}
      disabledReason={na[key]}
      invalid={bad(key)}
      testId={`filter-${key}`}
    />
  );
  const historic = target === "historic-process";
  const connTenant = api.config().tenantId ?? "";

  const quick: React.ReactNode = (
    <>
      {text("processInstanceId", "Instance ID")}
      {text("businessKey", "Business key", "e.g. 123456 or %123%")}
      <ProcessDefinitionSelector
        id="inst-f-definition"
        value={{ key: d.processDefinitionKey, id: d.processDefinitionId }}
        onChange={(v) =>
          f.setDraft((p) => ({ ...p, processDefinitionKey: v.key, processDefinitionId: v.id }))
        }
        tenantId={d.tenantId.trim() || connTenant}
      />
      <FilterField
        id="inst-f-status"
        label="Status"
        value={d.status}
        onChange={(v) => f.setDraft((p) => ({ ...p, status: v as InstanceStatus }))}
        options={INSTANCE_STATUS_OPTIONS}
        invalid={bad("status")}
        testId="filter-status"
      />
    </>
  );

  const advanced: React.ReactNode = (
    <>
      {text("processDefinitionKey", "Definition key (all versions)")}
      {text("processDefinitionId", "Definition ID (one version)")}
      {text("processDefinitionName", "Definition name")}
      {text("processInstanceName", "Instance name")}
      {text("startedBy", "Started by")}
      <FilterField
        id="inst-f-tenantId"
        label="Tenant ID"
        value={d.tenantId}
        onChange={set("tenantId")}
        placeholder={connTenant ? `connection: ${connTenant}` : "any"}
        hint={connTenant ? "Blank uses the active connection tenant" : null}
        testId="filter-tenantId"
      />
      <FilterRange
        idPrefix="inst-f-started"
        label="Start date"
        from={d.startedAfter}
        to={d.startedBefore}
        onFrom={set("startedAfter")}
        onTo={set("startedBefore")}
        invalidFrom={bad("startedAfter")}
        invalidTo={bad("startedBefore")}
        hint="Local time"
      />
      <FilterRange
        idPrefix="inst-f-ended"
        label="End date (history)"
        from={d.finishedAfter}
        to={d.finishedBefore}
        onFrom={set("finishedAfter")}
        onTo={set("finishedBefore")}
        invalidFrom={bad("finishedAfter")}
        invalidTo={bad("finishedBefore")}
        disabledReason={
          historic || d.finishedAfter || d.finishedBefore
            ? null
            : 'Only for status "Completed" or "All" (history endpoint).'
        }
        hint="Local time"
      />
    </>
  );

  return (
    <AdvancedFilterPanel
      idPrefix="instances"
      open={f.panelOpen}
      onOpenChange={f.setPanelOpen}
      advancedOpen={f.advancedOpen}
      onAdvancedOpenChange={f.setAdvancedOpen}
      chips={f.chips}
      status={{
        value: f.applied.status,
        options: BAR_STATUSES,
        issuesFor: (s) => draftIssues({ ...f.applied, status: s as InstanceStatus }, caps),
        onSwitch: (s) => f.switchStatus(s as InstanceStatus),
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
