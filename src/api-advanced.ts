// SPDX-License-Identifier: Apache-2.0

/**
 * Advanced REST wrappers — server-side filtered queries (POST /query/*),
 * executions, instance migration, task identity links and suspended jobs.
 *
 * Extracted from src/api.ts for the NFR-21 50 KB navigability limit. Built by
 * a factory over api.ts's `request` so every call still funnels through the
 * single request()/Inspector-log/auth path (no import cycle at runtime).
 */

import type { QueryParams, request as Request } from "./api";
import type {
  FlowableExecution,
  FlowableHistoricProcessInstance,
  FlowableHistoricTask,
  FlowableIdentityLink,
  FlowableJob,
  FlowablePage,
  FlowableProcessInstance,
  FlowableTask,
  ProcessInstanceMigrationDocument,
} from "./api-types";

export function createAdvancedApi(request: typeof Request) {
  // ── Advanced server-side filtering (POST /query/*) ─────────────────────
  // The engine executes every filter, the pagination (start/size) and the
  // sorting (sort/order) — all carried in the JSON body (PaginateRequest).
  // Bodies are produced by the typed builders in lib/filters/query-builders.ts.
  const queryProcessInstances = (body: object, signal?: AbortSignal) =>
    request<FlowablePage<FlowableProcessInstance>>("POST", "/query/process-instances", {
      body,
      signal,
    });
  const queryHistoricProcessInstances = (body: object, signal?: AbortSignal) =>
    request<FlowablePage<FlowableHistoricProcessInstance>>(
      "POST",
      "/query/historic-process-instances",
      { body, signal },
    );
  const queryTasks = (body: object, signal?: AbortSignal) =>
    request<FlowablePage<FlowableTask>>("POST", "/query/tasks", { body, signal });
  const queryHistoricTasks = (body: object, signal?: AbortSignal) =>
    request<FlowablePage<FlowableHistoricTask>>("POST", "/query/historic-task-instances", {
      body,
      signal,
    });
  // Executions of one process instance: where its tokens currently sit.
  const listExecutions = (params?: QueryParams) =>
    request<FlowablePage<FlowableExecution>>("GET", "/runtime/executions", { params });
  const migrateProcessInstance = (id: string, doc: ProcessInstanceMigrationDocument) =>
    request<void>("POST", `/runtime/process-instances/${id}/migrate`, { body: doc });
  /**
   * List a runtime task's identity links: assignee, owner, candidate users /
   * groups, participants. Response is a BARE ARRAY of FlowableIdentityLink.
   * Verified live on flowable-rest 7.2.0 (unknown task id → 404).
   */
  const listTaskIdentityLinks = (taskId: string) =>
    request<FlowableIdentityLink[]>("GET", `/runtime/tasks/${taskId}/identitylinks`);
  // Jobs parked while their process instance is suspended. Separate namespace
  // like timer / dead-letter jobs; read-only here (they resume with the instance).
  const listSuspendedJobs = (params?: QueryParams) =>
    request<FlowablePage<FlowableJob>>("GET", "/management/suspended-jobs", { params });

  return {
    queryProcessInstances,
    queryHistoricProcessInstances,
    queryTasks,
    queryHistoricTasks,
    listExecutions,
    migrateProcessInstance,
    listTaskIdentityLinks,
    listSuspendedJobs,
  };
}
