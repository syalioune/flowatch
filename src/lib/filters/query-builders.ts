// SPDX-License-Identifier: Apache-2.0

/**
 * Typed request-body builders for the four Flowable query endpoints:
 *
 *   POST /query/process-instances           → ProcessInstanceQueryRequest
 *   POST /query/historic-process-instances  → HistoricProcessInstanceQueryRequest
 *   POST /query/tasks                       → TaskQueryRequest
 *   POST /query/historic-task-instances     → HistoricTaskInstanceQueryRequest
 *
 * Every property name below exists in the corresponding flowable-rest DTO AND
 * is applied by its resource (verified against the 6.7.2 and 7.2.0 sources;
 * version-gated ones per engine-capabilities.ts). Pagination (start/size) and
 * sorting (sort/order) travel in the body too — all four DTOs extend
 * PaginateRequest and PaginateListUtil prefers body values.
 *
 * Builders never drop a filter silently: a filter that the target endpoint /
 * engine version cannot execute produces a {@link FilterIssue} and the query
 * is not sent (Flowable would otherwise ignore the unknown property and
 * return unfiltered rows).
 */

import type { CapabilityFlag, EngineCapabilities } from "./engine-capabilities";
import { CAPABILITY_MIN_VERSION } from "./engine-capabilities";
import {
  isVariableConditionTouched,
  localDateTimeToIso,
  type QueryTarget,
  type QueryVariable,
  toQueryVariable,
  type VariableCondition,
} from "./variables";

// ── Filter state ──────────────────────────────────────────────────────────

/** running/active/suspended → runtime endpoint; completed/all → history. */
export type InstanceStatus = "running" | "active" | "suspended" | "completed" | "all";
/** open/active/suspended → runtime endpoint; completed/all → history. */
export type TaskStatus = "open" | "active" | "suspended" | "completed" | "all";
/** Existing /tasks quick filter (URL search param `assignee`). */
export type TaskAssigneeMode = "me" | "all" | "unassigned";

export interface InstanceFilters {
  status: InstanceStatus;
  processInstanceId: string;
  businessKey: string;
  processDefinitionId: string;
  processDefinitionKey: string;
  processDefinitionName: string;
  processInstanceName: string;
  startedBy: string;
  /** datetime-local strings (browser local time) */
  startedAfter: string;
  startedBefore: string;
  finishedAfter: string;
  finishedBefore: string;
  tenantId: string;
  variables: VariableCondition[];
}

export interface TaskFilters {
  status: TaskStatus;
  taskId: string;
  name: string;
  taskDefinitionKey: string;
  processInstanceId: string;
  businessKey: string;
  processDefinitionId: string;
  processDefinitionKey: string;
  processDefinitionName: string;
  assignee: string;
  candidateUser: string;
  candidateGroup: string;
  owner: string;
  priorityMin: string;
  priorityMax: string;
  createdAfter: string;
  createdBefore: string;
  dueAfter: string;
  dueBefore: string;
  tenantId: string;
  variables: VariableCondition[];
}

export const emptyInstanceFilters = (): InstanceFilters => ({
  status: "running",
  processInstanceId: "",
  businessKey: "",
  processDefinitionId: "",
  processDefinitionKey: "",
  processDefinitionName: "",
  processInstanceName: "",
  startedBy: "",
  startedAfter: "",
  startedBefore: "",
  finishedAfter: "",
  finishedBefore: "",
  tenantId: "",
  variables: [],
});

export const emptyTaskFilters = (): TaskFilters => ({
  status: "open",
  taskId: "",
  name: "",
  taskDefinitionKey: "",
  processInstanceId: "",
  businessKey: "",
  processDefinitionId: "",
  processDefinitionKey: "",
  processDefinitionName: "",
  assignee: "",
  candidateUser: "",
  candidateGroup: "",
  owner: "",
  priorityMin: "",
  priorityMax: "",
  createdAfter: "",
  createdBefore: "",
  dueAfter: "",
  dueBefore: "",
  tenantId: "",
  variables: [],
});

export const instanceTarget = (s: InstanceStatus): QueryTarget =>
  s === "completed" || s === "all" ? "historic-process" : "runtime-process";

export const taskTarget = (s: TaskStatus): QueryTarget =>
  s === "completed" || s === "all" ? "historic-task" : "runtime-task";

// ── Request DTO shapes (subset of the Flowable DTOs that Flowatch sends) ──

interface PaginateRequest {
  start: number;
  size: number;
  sort?: string;
  order?: "asc" | "desc";
}

export interface ProcessInstanceQueryRequest extends PaginateRequest {
  processInstanceId?: string;
  processBusinessKey?: string;
  processBusinessKeyLike?: string;
  processDefinitionId?: string;
  processDefinitionKey?: string;
  processDefinitionKeyLike?: string;
  processDefinitionName?: string;
  processDefinitionNameLike?: string;
  processInstanceName?: string;
  processInstanceNameLike?: string;
  startedBy?: string;
  startedAfter?: string;
  startedBefore?: string;
  suspended?: boolean;
  tenantId?: string;
  variables?: QueryVariable[];
}

export interface HistoricProcessInstanceQueryRequest
  extends Omit<ProcessInstanceQueryRequest, "suspended"> {
  finished?: boolean;
  finishedAfter?: string;
  finishedBefore?: string;
}

export interface TaskQueryRequest extends PaginateRequest {
  taskId?: string;
  name?: string;
  nameLike?: string;
  taskDefinitionKey?: string;
  taskDefinitionKeyLike?: string;
  processInstanceId?: string;
  processInstanceBusinessKey?: string;
  processInstanceBusinessKeyLike?: string;
  processDefinitionId?: string;
  processDefinitionKey?: string;
  processDefinitionKeyLike?: string;
  processDefinitionName?: string;
  processDefinitionNameLike?: string;
  assignee?: string;
  assigneeLike?: string;
  unassigned?: boolean;
  candidateUser?: string;
  candidateGroup?: string;
  owner?: string;
  ownerLike?: string;
  minimumPriority?: number;
  maximumPriority?: number;
  createdAfter?: string;
  createdBefore?: string;
  dueAfter?: string;
  dueBefore?: string;
  active?: boolean;
  tenantId?: string;
  taskVariables?: QueryVariable[];
  processInstanceVariables?: QueryVariable[];
}

export interface HistoricTaskInstanceQueryRequest extends PaginateRequest {
  taskId?: string;
  taskName?: string;
  taskNameLike?: string;
  taskDefinitionKey?: string;
  taskDefinitionKeyLike?: string;
  processInstanceId?: string;
  processBusinessKey?: string;
  processBusinessKeyLike?: string;
  processDefinitionId?: string;
  processDefinitionKey?: string;
  processDefinitionKeyLike?: string;
  processDefinitionName?: string;
  processDefinitionNameLike?: string;
  taskAssignee?: string;
  taskAssigneeLike?: string;
  taskCandidateGroup?: string;
  taskOwner?: string;
  taskOwnerLike?: string;
  taskMinPriority?: number;
  taskMaxPriority?: number;
  taskCreatedAfter?: string;
  taskCreatedBefore?: string;
  dueDateAfter?: string;
  dueDateBefore?: string;
  finished?: boolean;
  tenantId?: string;
  taskVariables?: QueryVariable[];
  processVariables?: QueryVariable[];
}

// ── Build context / result ────────────────────────────────────────────────

export interface FilterIssue {
  /** Filter field key ("businessKey", "variables.<id>", "sort", …). */
  field: string;
  message: string;
}

export interface BuildContext {
  caps: EngineCapabilities;
  /** 1-based page number. */
  page: number;
  size: number;
  /** Logical sort key (see INSTANCE_SORTS / TASK_SORTS); "" → endpoint default. */
  sort: string;
  order: "asc" | "desc";
  /** Active connection tenant — applied when the Tenant filter is blank. */
  connectionTenantId: string;
}

export type BuildResult<B> =
  | { ok: true; target: QueryTarget; body: B; sort: string }
  | { ok: false; target: QueryTarget; issues: FilterIssue[] };

// ── Field mapping ─────────────────────────────────────────────────────────

interface PropMapping {
  /** DTO property for an exact match. */
  exact: string;
  /** DTO property for a `%` wildcard match; absent → wildcards rejected. */
  like?: string;
  /** Capability required for the like property. */
  likeCap?: CapabilityFlag;
  /** Capability required for the exact property. */
  exactCap?: CapabilityFlag;
}

/** null → not supported on that endpoint (reason in `unsupported`). */
interface TextFieldSpec {
  label: string;
  wildcard: boolean;
  map: Partial<Record<QueryTarget, PropMapping>>;
  unsupported?: Partial<Record<QueryTarget, string>>;
}

const TARGET_LABEL: Record<QueryTarget, string> = {
  "runtime-process": "running process instances",
  "historic-process": "historic process instances",
  "runtime-task": "open tasks",
  "historic-task": "historic tasks",
};

const capMessage = (label: string, cap: CapabilityFlag, caps: EngineCapabilities) =>
  `${label} requires Flowable ${CAPABILITY_MIN_VERSION[cap]} or newer (connected engine: ${
    caps.version ?? "unknown version"
  }).`;

function applyText(
  body: Record<string, unknown>,
  issues: FilterIssue[],
  field: string,
  raw: string,
  spec: TextFieldSpec,
  target: QueryTarget,
  caps: EngineCapabilities,
): void {
  const v = raw.trim();
  if (!v) return;
  const m = spec.map[target];
  if (!m) {
    issues.push({
      field,
      message:
        spec.unsupported?.[target] ??
        `${spec.label} is not supported by Flowable for ${TARGET_LABEL[target]}.`,
    });
    return;
  }
  const wildcard = spec.wildcard && v.includes("%");
  if (wildcard) {
    if (!m.like) {
      issues.push({ field, message: `${spec.label}: wildcards (%) are not supported.` });
      return;
    }
    if (m.likeCap && !caps[m.likeCap]) {
      issues.push({
        field,
        message: capMessage(`${spec.label} with wildcards (%)`, m.likeCap, caps),
      });
      return;
    }
    body[m.like] = v;
    return;
  }
  if (m.exactCap && !caps[m.exactCap]) {
    issues.push({ field, message: capMessage(spec.label, m.exactCap, caps) });
    return;
  }
  body[m.exact] = v;
}

function applyDateRange(
  body: Record<string, unknown>,
  issues: FilterIssue[],
  label: string,
  from: { field: string; raw: string; prop: string },
  to: { field: string; raw: string; prop: string },
): void {
  const fromIso = from.raw.trim() ? localDateTimeToIso(from.raw) : null;
  const toIso = to.raw.trim() ? localDateTimeToIso(to.raw) : null;
  if (from.raw.trim() && !fromIso)
    issues.push({ field: from.field, message: `${label} from: invalid date` });
  if (to.raw.trim() && !toIso)
    issues.push({ field: to.field, message: `${label} to: invalid date` });
  if (fromIso && toIso && fromIso > toIso) {
    issues.push({ field: to.field, message: `${label}: "from" must not be after "to".` });
    return;
  }
  if (fromIso) body[from.prop] = fromIso;
  if (toIso) body[to.prop] = toIso;
}

function applyVariables(
  body: Record<string, unknown>,
  issues: FilterIssue[],
  conditions: VariableCondition[],
  target: QueryTarget,
): void {
  const processProp =
    target === "runtime-task"
      ? "processInstanceVariables"
      : target === "historic-task"
        ? "processVariables"
        : "variables";
  const taskProp = "taskVariables";
  const processVars: QueryVariable[] = [];
  const taskVars: QueryVariable[] = [];
  conditions.forEach((c, i) => {
    // A completely untouched row is an unfinished UI row, not a filter.
    if (!isVariableConditionTouched(c)) return;
    const r = toQueryVariable(c, target);
    if (!r.ok) {
      issues.push({ field: `variables.${c.id}`, message: `Variable #${i + 1}: ${r.error}` });
      return;
    }
    (c.scope === "task" ? taskVars : processVars).push(r.variable);
  });
  if (processVars.length) body[processProp] = processVars;
  if (taskVars.length) body[taskProp] = taskVars;
}

function applyTenant(
  body: Record<string, unknown>,
  filterTenant: string,
  connTenant: string,
): void {
  const t = filterTenant.trim() || connTenant.trim();
  // An empty tenant would mean "tenant ''" to the engine — omit instead
  // (same rule as the pre-existing list loaders).
  if (t) body.tenantId = t;
}

// ── Sorting ───────────────────────────────────────────────────────────────

export interface SortOption {
  /** Logical key used in the URL (?sort=). */
  key: string;
  label: string;
  /** Engine sort property per endpoint; absent → not sortable there. */
  props: Partial<Record<QueryTarget, string>>;
  /** Capability required per endpoint. */
  caps?: Partial<Record<QueryTarget, CapabilityFlag>>;
}

export const INSTANCE_SORTS: SortOption[] = [
  {
    key: "startTime",
    label: "Start time",
    props: { "runtime-process": "startTime", "historic-process": "startTime" },
  },
  { key: "endTime", label: "End time", props: { "historic-process": "endTime" } },
  { key: "duration", label: "Duration", props: { "historic-process": "duration" } },
  {
    key: "businessKey",
    label: "Business key",
    props: { "runtime-process": "businessKey", "historic-process": "businessKey" },
    caps: { "runtime-process": "runtimeProcessSortBusinessKey" },
  },
  {
    key: "processDefinitionId",
    label: "Definition",
    props: { "runtime-process": "processDefinitionId", "historic-process": "processDefinitionId" },
  },
  {
    key: "processDefinitionKey",
    label: "Definition key",
    props: { "runtime-process": "processDefinitionKey" },
  },
  {
    key: "id",
    label: "Instance ID",
    props: { "runtime-process": "id", "historic-process": "processInstanceId" },
  },
  {
    key: "tenantId",
    label: "Tenant",
    props: { "runtime-process": "tenantId", "historic-process": "tenantId" },
  },
];

export const TASK_SORTS: SortOption[] = [
  {
    key: "createTime",
    label: "Created",
    props: { "runtime-task": "createTime", "historic-task": "startTime" },
  },
  { key: "endTime", label: "Completed", props: { "historic-task": "endTime" } },
  {
    key: "dueDate",
    label: "Due date",
    props: { "runtime-task": "dueDate", "historic-task": "dueDate" },
  },
  {
    key: "priority",
    label: "Priority",
    props: { "runtime-task": "priority", "historic-task": "priority" },
  },
  { key: "name", label: "Name", props: { "runtime-task": "name", "historic-task": "name" } },
  {
    key: "assignee",
    label: "Assignee",
    props: { "runtime-task": "assignee", "historic-task": "assignee" },
    caps: { "runtime-task": "runtimeTaskSortAssigneeOwner" },
  },
  {
    key: "owner",
    label: "Owner",
    props: { "runtime-task": "owner", "historic-task": "owner" },
    caps: { "runtime-task": "runtimeTaskSortAssigneeOwner" },
  },
  {
    key: "processInstanceId",
    label: "Process instance",
    props: { "runtime-task": "processInstanceId", "historic-task": "processInstanceId" },
  },
  {
    key: "id",
    label: "Task ID",
    props: { "runtime-task": "id", "historic-task": "taskInstanceId" },
  },
  {
    key: "tenantId",
    label: "Tenant",
    props: { "runtime-task": "tenantId", "historic-task": "tenantId" },
  },
];

export const DEFAULT_INSTANCE_SORT = "startTime";
export const DEFAULT_TASK_SORT = "createTime";

/** Why a sort option is unavailable on the endpoint, or null. */
export function sortUnavailableReason(
  opt: SortOption,
  target: QueryTarget,
  caps: EngineCapabilities,
): string | null {
  if (!opt.props[target]) return `Not sortable for ${TARGET_LABEL[target]}`;
  const cap = opt.caps?.[target];
  if (cap && !caps[cap]) return `Requires Flowable ${CAPABILITY_MIN_VERSION[cap]}+`;
  return null;
}

function applySort(
  body: Record<string, unknown>,
  issues: FilterIssue[],
  options: SortOption[],
  fallback: string,
  ctx: BuildContext,
  target: QueryTarget,
): string {
  const key = ctx.sort || fallback;
  const opt = options.find((o) => o.key === key);
  if (!opt) {
    issues.push({ field: "sort", message: `Unknown sort "${key}".` });
    return key;
  }
  const reason = sortUnavailableReason(opt, target, ctx.caps);
  if (reason) {
    issues.push({ field: "sort", message: `Sort by ${opt.label}: ${reason}.` });
    return key;
  }
  body.sort = opt.props[target];
  body.order = ctx.order;
  return key;
}

function applyPaging(body: Record<string, unknown>, ctx: BuildContext): void {
  const size = Math.max(1, Math.floor(ctx.size));
  const page = Math.max(1, Math.floor(ctx.page));
  body.start = (page - 1) * size;
  body.size = size;
}

// ── Process instances ─────────────────────────────────────────────────────

const both = (m: PropMapping): Partial<Record<QueryTarget, PropMapping>> => ({
  "runtime-process": m,
  "historic-process": m,
});

const INSTANCE_TEXT: { key: keyof InstanceFilters; spec: TextFieldSpec }[] = [
  {
    key: "processInstanceId",
    spec: {
      label: "Process instance ID",
      wildcard: false,
      map: both({ exact: "processInstanceId" }),
    },
  },
  {
    key: "businessKey",
    spec: {
      label: "Business key",
      wildcard: true,
      map: both({ exact: "processBusinessKey", like: "processBusinessKeyLike" }),
    },
  },
  {
    key: "processDefinitionId",
    spec: {
      label: "Process definition ID",
      wildcard: false,
      map: both({ exact: "processDefinitionId" }),
    },
  },
  {
    key: "processDefinitionKey",
    spec: {
      label: "Process definition key",
      wildcard: true,
      map: both({
        exact: "processDefinitionKey",
        like: "processDefinitionKeyLike",
        likeCap: "processDefinitionLikeFilters",
      }),
    },
  },
  {
    key: "processDefinitionName",
    spec: {
      label: "Process definition name",
      wildcard: true,
      map: both({
        exact: "processDefinitionName",
        like: "processDefinitionNameLike",
        likeCap: "processDefinitionLikeFilters",
      }),
    },
  },
  {
    key: "processInstanceName",
    spec: {
      label: "Process instance name",
      wildcard: true,
      map: both({ exact: "processInstanceName", like: "processInstanceNameLike" }),
    },
  },
  {
    key: "startedBy",
    spec: { label: "Started by", wildcard: false, map: both({ exact: "startedBy" }) },
  },
];

function buildInstanceBody(
  f: InstanceFilters,
  ctx: BuildContext,
  target: "runtime-process" | "historic-process",
): BuildResult<Record<string, unknown>> {
  const body: Record<string, unknown> = {};
  const issues: FilterIssue[] = [];
  applyPaging(body, ctx);
  const sort = applySort(body, issues, INSTANCE_SORTS, DEFAULT_INSTANCE_SORT, ctx, target);

  for (const { key, spec } of INSTANCE_TEXT) {
    applyText(body, issues, key, f[key] as string, spec, target, ctx.caps);
  }
  applyDateRange(
    body,
    issues,
    "Start date",
    { field: "startedAfter", raw: f.startedAfter, prop: "startedAfter" },
    { field: "startedBefore", raw: f.startedBefore, prop: "startedBefore" },
  );
  if (target === "historic-process") {
    applyDateRange(
      body,
      issues,
      "End date",
      { field: "finishedAfter", raw: f.finishedAfter, prop: "finishedAfter" },
      { field: "finishedBefore", raw: f.finishedBefore, prop: "finishedBefore" },
    );
    if (f.status === "completed") body.finished = true;
    else if (f.status !== "all") {
      issues.push({ field: "status", message: `Status "${f.status}" needs the runtime endpoint.` });
    }
  } else {
    if (f.finishedAfter.trim() || f.finishedBefore.trim()) {
      issues.push({
        field: "finishedAfter",
        message:
          'End date filters only apply to history — choose status "Completed" or "All (incl. completed)".',
      });
    }
    if (f.status === "active") body.suspended = false;
    else if (f.status === "suspended") body.suspended = true;
    else if (f.status !== "running") {
      issues.push({ field: "status", message: `Status "${f.status}" needs the history endpoint.` });
    }
  }
  applyTenant(body, f.tenantId, ctx.connectionTenantId);
  applyVariables(body, issues, f.variables, target);

  if (issues.length) return { ok: false, target, issues };
  return { ok: true, target, body, sort };
}

export function buildProcessInstanceQuery(
  f: InstanceFilters,
  ctx: BuildContext,
): BuildResult<ProcessInstanceQueryRequest> {
  return buildInstanceBody(f, ctx, "runtime-process") as BuildResult<ProcessInstanceQueryRequest>;
}

export function buildHistoricProcessInstanceQuery(
  f: InstanceFilters,
  ctx: BuildContext,
): BuildResult<HistoricProcessInstanceQueryRequest> {
  return buildInstanceBody(
    f,
    ctx,
    "historic-process",
  ) as BuildResult<HistoricProcessInstanceQueryRequest>;
}

/** Dispatch on status: runtime vs historic endpoint. */
export function buildInstanceQuery(
  f: InstanceFilters,
  ctx: BuildContext,
): BuildResult<ProcessInstanceQueryRequest | HistoricProcessInstanceQueryRequest> {
  return instanceTarget(f.status) === "historic-process"
    ? buildHistoricProcessInstanceQuery(f, ctx)
    : buildProcessInstanceQuery(f, ctx);
}

// ── Tasks ─────────────────────────────────────────────────────────────────

const tasks = (
  rt: PropMapping | null,
  ht: PropMapping | null,
): Partial<Record<QueryTarget, PropMapping>> => {
  const out: Partial<Record<QueryTarget, PropMapping>> = {};
  if (rt) out["runtime-task"] = rt;
  if (ht) out["historic-task"] = ht;
  return out;
};

const TASK_TEXT: { key: keyof TaskFilters; spec: TextFieldSpec }[] = [
  {
    key: "taskId",
    spec: {
      label: "Task ID",
      wildcard: false,
      map: tasks({ exact: "taskId", exactCap: "runtimeTaskIdFilter" }, { exact: "taskId" }),
    },
  },
  {
    key: "name",
    spec: {
      label: "Task name",
      wildcard: true,
      map: tasks({ exact: "name", like: "nameLike" }, { exact: "taskName", like: "taskNameLike" }),
    },
  },
  {
    key: "taskDefinitionKey",
    spec: {
      label: "Task definition key",
      wildcard: true,
      map: tasks(
        { exact: "taskDefinitionKey", like: "taskDefinitionKeyLike" },
        { exact: "taskDefinitionKey", like: "taskDefinitionKeyLike" },
      ),
    },
  },
  {
    key: "processInstanceId",
    spec: {
      label: "Process instance ID",
      wildcard: false,
      map: tasks({ exact: "processInstanceId" }, { exact: "processInstanceId" }),
    },
  },
  {
    key: "businessKey",
    spec: {
      label: "Process business key",
      wildcard: true,
      map: tasks(
        { exact: "processInstanceBusinessKey", like: "processInstanceBusinessKeyLike" },
        { exact: "processBusinessKey", like: "processBusinessKeyLike" },
      ),
    },
  },
  {
    key: "processDefinitionId",
    spec: {
      label: "Process definition ID",
      wildcard: false,
      map: tasks({ exact: "processDefinitionId" }, { exact: "processDefinitionId" }),
    },
  },
  {
    key: "processDefinitionKey",
    spec: {
      label: "Process definition key",
      wildcard: true,
      map: tasks(
        { exact: "processDefinitionKey", like: "processDefinitionKeyLike" },
        { exact: "processDefinitionKey", like: "processDefinitionKeyLike" },
      ),
    },
  },
  {
    key: "processDefinitionName",
    spec: {
      label: "Process definition name",
      wildcard: true,
      map: tasks(
        { exact: "processDefinitionName", like: "processDefinitionNameLike" },
        { exact: "processDefinitionName", like: "processDefinitionNameLike" },
      ),
    },
  },
  {
    key: "assignee",
    spec: {
      label: "Assignee",
      wildcard: true,
      map: tasks(
        { exact: "assignee", like: "assigneeLike" },
        { exact: "taskAssignee", like: "taskAssigneeLike" },
      ),
    },
  },
  {
    key: "candidateUser",
    spec: {
      label: "Candidate user",
      wildcard: false,
      map: tasks({ exact: "candidateUser" }, null),
      unsupported: {
        "historic-task":
          "Candidate user is not supported by Flowable for historic tasks (HistoricTaskInstanceQueryRequest has no candidate-user property).",
      },
    },
  },
  {
    key: "candidateGroup",
    spec: {
      label: "Candidate group",
      wildcard: false,
      map: tasks({ exact: "candidateGroup" }, { exact: "taskCandidateGroup" }),
    },
  },
  {
    key: "owner",
    spec: {
      label: "Owner",
      wildcard: true,
      map: tasks(
        { exact: "owner", like: "ownerLike" },
        { exact: "taskOwner", like: "taskOwnerLike" },
      ),
    },
  },
];

function applyPriority(
  body: Record<string, unknown>,
  issues: FilterIssue[],
  f: TaskFilters,
  minProp: string,
  maxProp: string,
): void {
  const parse = (field: string, raw: string, label: string): number | null => {
    const v = raw.trim();
    if (!v) return null;
    if (!/^[-+]?\d+$/.test(v)) {
      issues.push({ field, message: `${label}: "${v}" is not a whole number` });
      return null;
    }
    return Number(v);
  };
  const min = parse("priorityMin", f.priorityMin, "Priority from");
  const max = parse("priorityMax", f.priorityMax, "Priority to");
  if (min !== null && max !== null && min > max) {
    issues.push({
      field: "priorityMax",
      message: 'Priority: "from" must not be greater than "to".',
    });
    return;
  }
  if (min !== null) body[minProp] = min;
  if (max !== null) body[maxProp] = max;
}

export interface TaskBuildContext extends BuildContext {
  /** Quick filter from the URL (`?assignee=`). */
  assigneeMode: TaskAssigneeMode;
  /** Connection username for assigneeMode "me" (trimmed; "" → falls back to all). */
  username: string;
}

function buildTaskBody(
  f: TaskFilters,
  ctx: TaskBuildContext,
  target: "runtime-task" | "historic-task",
): BuildResult<Record<string, unknown>> {
  const body: Record<string, unknown> = {};
  const issues: FilterIssue[] = [];
  const historic = target === "historic-task";
  applyPaging(body, ctx);
  const sort = applySort(body, issues, TASK_SORTS, DEFAULT_TASK_SORT, ctx, target);

  for (const { key, spec } of TASK_TEXT) {
    // The quick "Mine" / "Unassigned" modes own the assignee filter.
    if (key === "assignee" && ctx.assigneeMode !== "all" && f.assignee.trim()) {
      issues.push({
        field: "assignee",
        message: `Assignee filter conflicts with the "${ctx.assigneeMode === "me" ? "Mine" : "Unassigned"}" quick filter — choose "All" or clear Assignee.`,
      });
      continue;
    }
    applyText(body, issues, key, f[key] as string, spec, target, ctx.caps);
  }

  if (ctx.assigneeMode === "me" && ctx.username) {
    body[historic ? "taskAssignee" : "assignee"] = ctx.username;
  } else if (ctx.assigneeMode === "unassigned") {
    if (historic) {
      issues.push({
        field: "assigneeMode",
        message:
          '"Unassigned" is not supported by Flowable for historic tasks — choose "All" or "Mine".',
      });
    } else {
      // NB: the engine applies taskUnassigned() for ANY non-null value
      // (even false) — only ever send `true`.
      body.unassigned = true;
    }
  }

  applyPriority(
    body,
    issues,
    f,
    historic ? "taskMinPriority" : "minimumPriority",
    historic ? "taskMaxPriority" : "maximumPriority",
  );
  applyDateRange(
    body,
    issues,
    "Created date",
    {
      field: "createdAfter",
      raw: f.createdAfter,
      prop: historic ? "taskCreatedAfter" : "createdAfter",
    },
    {
      field: "createdBefore",
      raw: f.createdBefore,
      prop: historic ? "taskCreatedBefore" : "createdBefore",
    },
  );
  applyDateRange(
    body,
    issues,
    "Due date",
    { field: "dueAfter", raw: f.dueAfter, prop: historic ? "dueDateAfter" : "dueAfter" },
    { field: "dueBefore", raw: f.dueBefore, prop: historic ? "dueDateBefore" : "dueBefore" },
  );

  if (historic) {
    if (f.status === "completed") body.finished = true;
    else if (f.status !== "all") {
      issues.push({ field: "status", message: `Status "${f.status}" needs the runtime endpoint.` });
    }
  } else if (f.status === "active") body.active = true;
  else if (f.status === "suspended") body.active = false;
  else if (f.status !== "open") {
    issues.push({ field: "status", message: `Status "${f.status}" needs the history endpoint.` });
  }

  applyTenant(body, f.tenantId, ctx.connectionTenantId);
  applyVariables(body, issues, f.variables, target);

  if (issues.length) return { ok: false, target, issues };
  return { ok: true, target, body, sort };
}

export function buildTaskQuery(
  f: TaskFilters,
  ctx: TaskBuildContext,
): BuildResult<TaskQueryRequest> {
  return buildTaskBody(f, ctx, "runtime-task") as BuildResult<TaskQueryRequest>;
}

export function buildHistoricTaskQuery(
  f: TaskFilters,
  ctx: TaskBuildContext,
): BuildResult<HistoricTaskInstanceQueryRequest> {
  return buildTaskBody(f, ctx, "historic-task") as BuildResult<HistoricTaskInstanceQueryRequest>;
}

export function buildAnyTaskQuery(
  f: TaskFilters,
  ctx: TaskBuildContext,
): BuildResult<TaskQueryRequest | HistoricTaskInstanceQueryRequest> {
  return taskTarget(f.status) === "historic-task"
    ? buildHistoricTaskQuery(f, ctx)
    : buildTaskQuery(f, ctx);
}

/** Per-field "not available here" reasons for the UI (disable + hint). */
export function unavailableTextFields(
  page: "instances" | "tasks",
  target: QueryTarget,
  caps: EngineCapabilities,
): Record<string, string> {
  const out: Record<string, string> = {};
  const list = page === "instances" ? INSTANCE_TEXT : TASK_TEXT;
  for (const { key, spec } of list) {
    const m = spec.map[target];
    if (!m) {
      out[key] =
        spec.unsupported?.[target] ?? `Not supported by Flowable for ${TARGET_LABEL[target]}.`;
    } else if (m.exactCap && !caps[m.exactCap]) {
      out[key] = capMessage(spec.label, m.exactCap, caps);
    }
  }
  return out;
}

/** Fields whose wildcard (%) support depends on the engine version. */
export function wildcardHint(
  page: "instances" | "tasks",
  key: string,
  target: QueryTarget,
  caps: EngineCapabilities,
): string | null {
  const list = page === "instances" ? INSTANCE_TEXT : TASK_TEXT;
  const spec = list.find((x) => x.key === key)?.spec;
  if (!spec?.wildcard) return null;
  const m = spec.map[target];
  if (!m?.like) return null;
  if (m.likeCap && !caps[m.likeCap]) return null;
  return "Use % as wildcard";
}
