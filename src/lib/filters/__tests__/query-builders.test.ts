// SPDX-License-Identifier: Apache-2.0

/**
 * Request-body generation for the four Flowable query endpoints. Every
 * expected property name is a real flowable-rest DTO property (6.7.2 / 7.2.0).
 */

import { describe, expect, it } from "vitest";
import { capabilitiesFor } from "../engine-capabilities";
import {
  type BuildContext,
  buildAnyTaskQuery,
  buildHistoricProcessInstanceQuery,
  buildHistoricTaskQuery,
  buildInstanceQuery,
  buildProcessInstanceQuery,
  buildTaskQuery,
  emptyInstanceFilters,
  emptyTaskFilters,
  type InstanceFilters,
  type TaskBuildContext,
  type TaskFilters,
  unavailableTextFields,
} from "../query-builders";
import type { VariableCondition } from "../variables";

const CAPS_72 = capabilitiesFor("7.2.0");
const CAPS_67 = capabilitiesFor("6.7.3-SNAPSHOT");

const ctx = (over: Partial<BuildContext> = {}): BuildContext => ({
  caps: CAPS_72,
  page: 1,
  size: 50,
  sort: "",
  order: "desc",
  connectionTenantId: "",
  ...over,
});

const tctx = (over: Partial<TaskBuildContext> = {}): TaskBuildContext => ({
  ...ctx(),
  assigneeMode: "all",
  username: "kermit",
  ...over,
});

const inst = (over: Partial<InstanceFilters> = {}): InstanceFilters => ({
  ...emptyInstanceFilters(),
  ...over,
});
const task = (over: Partial<TaskFilters> = {}): TaskFilters => ({ ...emptyTaskFilters(), ...over });

let n = 0;
const v = (over: Partial<VariableCondition>): VariableCondition => ({
  id: `v${++n}`,
  scope: "process",
  name: "x",
  operator: "equals",
  type: "string",
  value: "",
  ...over,
});

const ok = <B>(r: { ok: boolean; body?: B; issues?: unknown }): B => {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.issues)}`);
  return r.body as B;
};
const issues = (r: { ok: boolean; issues?: { field: string; message: string }[] }) =>
  r.ok ? [] : (r.issues ?? []);

describe("process instances — runtime (POST /query/process-instances)", () => {
  it("empty filters → only paging + default sort", () => {
    expect(ok(buildProcessInstanceQuery(inst(), ctx()))).toEqual({
      start: 0,
      size: 50,
      sort: "startTime",
      order: "desc",
    });
  });

  it("the spec example: definition key + business key + integer variable", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({
          processDefinitionKey: "transportProcess",
          businessKey: "123456",
          variables: [v({ name: "companyId", type: "integer", value: "34" })],
        }),
        ctx(),
      ),
    );
    expect(body).toMatchObject({
      processDefinitionKey: "transportProcess",
      processBusinessKey: "123456",
      variables: [{ name: "companyId", value: 34, operation: "equals", type: "integer" }],
    });
  });

  it("combines every scalar filter", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({
          processInstanceId: "pi-1",
          businessKey: "BK",
          processDefinitionId: "def:3:9",
          processDefinitionKey: "transport",
          processDefinitionName: "Transport",
          processInstanceName: "Run 1",
          startedBy: "kermit",
          tenantId: "acme",
          status: "suspended",
        }),
        ctx(),
      ),
    );
    expect(body).toMatchObject({
      processInstanceId: "pi-1",
      processBusinessKey: "BK",
      processDefinitionId: "def:3:9",
      processDefinitionKey: "transport",
      processDefinitionName: "Transport",
      processInstanceName: "Run 1",
      startedBy: "kermit",
      tenantId: "acme",
      suspended: true,
    });
  });

  it("status active → suspended:false; running → no status property", () => {
    expect(ok(buildProcessInstanceQuery(inst({ status: "active" }), ctx())).suspended).toBe(false);
    expect(ok(buildProcessInstanceQuery(inst({ status: "running" }), ctx()))).not.toHaveProperty(
      "suspended",
    );
  });

  it("% wildcard switches to the *Like property", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({ businessKey: "%123%", processInstanceName: "Run%", processDefinitionKey: "trans%" }),
        ctx(),
      ),
    );
    expect(body).toMatchObject({
      processBusinessKeyLike: "%123%",
      processInstanceNameLike: "Run%",
      processDefinitionKeyLike: "trans%",
    });
    expect(body).not.toHaveProperty("processBusinessKey");
  });

  it("definition key/name wildcards are rejected on Flowable 6.7 (not silently dropped)", () => {
    const r = buildProcessInstanceQuery(
      inst({ processDefinitionKey: "trans%" }),
      ctx({ caps: CAPS_67 }),
    );
    expect(r.ok).toBe(false);
    expect(issues(r)[0]?.message).toMatch(/requires Flowable 7\.1\.0/);
  });

  it("end-date filters on the runtime endpoint are reported, not dropped", () => {
    const r = buildProcessInstanceQuery(inst({ finishedAfter: "2026-01-01T00:00" }), ctx());
    expect(r.ok).toBe(false);
    expect(issues(r)[0]?.field).toBe("finishedAfter");
  });

  it("uses the connection tenant when the tenant filter is blank, and omits empty tenants", () => {
    expect(
      ok(buildProcessInstanceQuery(inst(), ctx({ connectionTenantId: "acme" }))).tenantId,
    ).toBe("acme");
    expect(
      ok(
        buildProcessInstanceQuery(inst({ tenantId: "other" }), ctx({ connectionTenantId: "acme" })),
      ).tenantId,
    ).toBe("other");
    expect(ok(buildProcessInstanceQuery(inst(), ctx()))).not.toHaveProperty("tenantId");
  });
});

describe("process instances — history (POST /query/historic-process-instances)", () => {
  it("completed → finished:true + end-date range", () => {
    const body = ok(
      buildHistoricProcessInstanceQuery(
        inst({
          status: "completed",
          finishedAfter: "2026-01-01T00:00",
          finishedBefore: "2026-01-31T23:59",
        }),
        ctx(),
      ),
    );
    expect(body.finished).toBe(true);
    expect(body.finishedAfter).toBe(new Date("2026-01-01T00:00").toISOString());
    expect(body.finishedBefore).toBe(new Date("2026-01-31T23:59").toISOString());
  });

  it("all → no finished property", () => {
    expect(
      ok(buildHistoricProcessInstanceQuery(inst({ status: "all" }), ctx())),
    ).not.toHaveProperty("finished");
  });

  it("buildInstanceQuery dispatches on status", () => {
    expect(buildInstanceQuery(inst({ status: "completed" }), ctx()).target).toBe(
      "historic-process",
    );
    expect(buildInstanceQuery(inst({ status: "active" }), ctx()).target).toBe("runtime-process");
  });

  it("notEqualsIgnoreCase is not supported for historic instances", () => {
    const r = buildHistoricProcessInstanceQuery(
      inst({ status: "all", variables: [v({ operator: "notEqualsIgnoreCase", value: "a" })] }),
      ctx(),
    );
    expect(r.ok).toBe(false);
    expect(issues(r)[0]?.message).toMatch(/historic process instances/);
    // …but it is on the runtime endpoint
    expect(
      buildProcessInstanceQuery(
        inst({ variables: [v({ operator: "notEqualsIgnoreCase", value: "a" })] }),
        ctx(),
      ).ok,
    ).toBe(true);
  });
});

describe("variables", () => {
  it("multiple variables are AND-combined in one array, in order", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({
          variables: [
            v({ name: "companyId", type: "integer", value: "34" }),
            v({ name: "orderNumber", operator: "like", value: "%12345%" }),
            v({ name: "customerCode", value: "GRUBER" }),
            v({ name: "amount", operator: "greaterThan", type: "double", value: "1000" }),
            v({ name: "approved", type: "boolean", value: "true" }),
          ],
        }),
        ctx(),
      ),
    );
    expect(body.variables).toEqual([
      { name: "companyId", operation: "equals", value: 34, type: "integer" },
      { name: "orderNumber", operation: "like", value: "%12345%", type: "string" },
      { name: "customerCode", operation: "equals", value: "GRUBER", type: "string" },
      { name: "amount", operation: "greaterThan", value: 1000, type: "double" },
      { name: "approved", operation: "equals", value: true, type: "boolean" },
    ]);
  });

  it("keeps boolean false and numeric 0 (falsy values are real filters)", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({
          variables: [
            v({ name: "approved", type: "boolean", value: "false" }),
            v({ name: "count", type: "integer", value: "0" }),
            v({ name: "big", type: "long", value: "0" }),
            v({ name: "ratio", type: "double", value: "0.0" }),
          ],
        }),
        ctx(),
      ),
    );
    expect(body.variables?.map((x) => x.value)).toEqual([false, 0, 0, 0]);
  });

  it("long and date types", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({
          variables: [
            v({ name: "orderId", type: "long", value: "9007199254740991" }),
            v({ name: "deadline", type: "date", operator: "lessThan", value: "2026-03-01T08:30" }),
          ],
        }),
        ctx(),
      ),
    );
    expect(body.variables?.[0]).toEqual({
      name: "orderId",
      operation: "equals",
      value: 9007199254740991,
      type: "long",
    });
    expect(body.variables?.[1]?.value).toBe(new Date("2026-03-01T08:30").toISOString());
    expect(String(body.variables?.[1]?.value)).toMatch(/Z$/);
  });

  it("rejects values the engine converter would reject", () => {
    const bad = [
      v({ type: "integer", value: "1.5" }),
      v({ type: "integer", value: "3000000000" }),
      v({ type: "long", value: "9007199254740993" }),
      v({ type: "double", value: "abc" }),
      v({ type: "date", value: "not-a-date" }),
      v({ type: "integer", operator: "like", value: "1" }),
      v({ type: "boolean", operator: "greaterThan", value: "true" }),
      v({ name: "", value: "x" }),
    ];
    const r = buildProcessInstanceQuery(inst({ variables: bad }), ctx());
    expect(issues(r)).toHaveLength(bad.length);
  });

  it("ignores completely untouched rows (an unfinished UI row is not a filter)", () => {
    const body = ok(
      buildProcessInstanceQuery(inst({ variables: [v({ name: "", value: "" })] }), ctx()),
    );
    expect(body).not.toHaveProperty("variables");
  });

  it("task-scope variables are rejected on process-instance endpoints", () => {
    const r = buildProcessInstanceQuery(
      inst({ variables: [v({ scope: "task", value: "a" })] }),
      ctx(),
    );
    expect(r.ok).toBe(false);
  });
});

describe("dates and time zones", () => {
  it("datetime-local values are interpreted in browser local time and sent as UTC ISO", () => {
    const body = ok(
      buildProcessInstanceQuery(
        inst({ startedAfter: "2026-06-15T00:00", startedBefore: "2026-06-15T23:59" }),
        ctx(),
      ),
    );
    const local = new Date(2026, 5, 15, 0, 0);
    expect(body.startedAfter).toBe(local.toISOString());
    expect(body.startedBefore).toBe(new Date(2026, 5, 15, 23, 59).toISOString());
  });

  it("from after to is an issue", () => {
    const r = buildProcessInstanceQuery(
      inst({ startedAfter: "2026-06-16T00:00", startedBefore: "2026-06-15T00:00" }),
      ctx(),
    );
    expect(r.ok).toBe(false);
  });
});

describe("pagination and sorting", () => {
  it("page/size → start offset", () => {
    expect(ok(buildProcessInstanceQuery(inst(), ctx({ page: 3, size: 25 })))).toMatchObject({
      start: 50,
      size: 25,
    });
  });

  it("logical sort keys map per endpoint", () => {
    expect(ok(buildProcessInstanceQuery(inst(), ctx({ sort: "id", order: "asc" })))).toMatchObject({
      sort: "id",
      order: "asc",
    });
    expect(
      ok(buildHistoricProcessInstanceQuery(inst({ status: "all" }), ctx({ sort: "id" }))),
    ).toMatchObject({
      sort: "processInstanceId",
    });
    expect(
      ok(buildHistoricTaskQuery(task({ status: "all" }), tctx({ sort: "createTime" }))),
    ).toMatchObject({
      sort: "startTime",
    });
  });

  it("an unsupported sort is an issue (end time on running instances, business key on 6.7)", () => {
    expect(buildProcessInstanceQuery(inst(), ctx({ sort: "endTime" })).ok).toBe(false);
    expect(buildProcessInstanceQuery(inst(), ctx({ sort: "businessKey", caps: CAPS_67 })).ok).toBe(
      false,
    );
    expect(buildProcessInstanceQuery(inst(), ctx({ sort: "businessKey" })).ok).toBe(true);
    expect(buildTaskQuery(task(), tctx({ sort: "assignee", caps: CAPS_67 })).ok).toBe(false);
  });
});

describe("tasks — runtime (POST /query/tasks)", () => {
  it("empty filters → paging + createTime desc", () => {
    expect(ok(buildTaskQuery(task(), tctx()))).toEqual({
      start: 0,
      size: 50,
      sort: "createTime",
      order: "desc",
    });
  });

  it("maps every filter to the TaskQueryRequest properties", () => {
    const body = ok(
      buildTaskQuery(
        task({
          taskId: "t-1",
          name: "Approve",
          taskDefinitionKey: "approve",
          processInstanceId: "pi-1",
          businessKey: "BK",
          processDefinitionId: "def:1:1",
          processDefinitionKey: "transport",
          processDefinitionName: "Transport",
          assignee: "kermit",
          candidateUser: "gonzo",
          candidateGroup: "sales",
          owner: "fozzie",
          priorityMin: "0",
          priorityMax: "80",
          createdAfter: "2026-01-01T00:00",
          dueBefore: "2026-02-01T00:00",
          status: "active",
          tenantId: "acme",
        }),
        tctx(),
      ),
    );
    expect(body).toMatchObject({
      taskId: "t-1",
      name: "Approve",
      taskDefinitionKey: "approve",
      processInstanceId: "pi-1",
      processInstanceBusinessKey: "BK",
      processDefinitionId: "def:1:1",
      processDefinitionKey: "transport",
      processDefinitionName: "Transport",
      assignee: "kermit",
      candidateUser: "gonzo",
      candidateGroup: "sales",
      owner: "fozzie",
      minimumPriority: 0,
      maximumPriority: 80,
      createdAfter: new Date("2026-01-01T00:00").toISOString(),
      dueBefore: new Date("2026-02-01T00:00").toISOString(),
      active: true,
      tenantId: "acme",
    });
  });

  it("process + task variables go to processInstanceVariables / taskVariables", () => {
    const body = ok(
      buildTaskQuery(
        task({
          variables: [
            v({ scope: "process", name: "companyId", type: "integer", value: "34" }),
            v({ scope: "task", name: "decision", value: "ok" }),
          ],
        }),
        tctx(),
      ),
    );
    expect(body.processInstanceVariables).toEqual([
      { name: "companyId", operation: "equals", value: 34, type: "integer" },
    ]);
    expect(body.taskVariables).toEqual([
      { name: "decision", operation: "equals", value: "ok", type: "string" },
    ]);
  });

  it("taskId needs Flowable 7.0.1 on the runtime endpoint", () => {
    const r = buildTaskQuery(task({ taskId: "t-1" }), tctx({ caps: CAPS_67 }));
    expect(r.ok).toBe(false);
    expect(issues(r)[0]?.message).toMatch(/7\.0\.1/);
    expect(unavailableTextFields("tasks", "runtime-task", CAPS_67).taskId).toBeTruthy();
    expect(unavailableTextFields("tasks", "runtime-task", CAPS_72).taskId).toBeUndefined();
  });

  it("quick filters: me → assignee, unassigned → unassigned:true (never false)", () => {
    expect(ok(buildTaskQuery(task(), tctx({ assigneeMode: "me" }))).assignee).toBe("kermit");
    const u = ok(buildTaskQuery(task(), tctx({ assigneeMode: "unassigned" })));
    expect(u.unassigned).toBe(true);
    expect(ok(buildTaskQuery(task(), tctx()))).not.toHaveProperty("unassigned");
  });

  it("Assignee filter conflicting with a quick filter is an issue", () => {
    expect(buildTaskQuery(task({ assignee: "gonzo" }), tctx({ assigneeMode: "me" })).ok).toBe(
      false,
    );
  });

  it("priority range validation", () => {
    expect(buildTaskQuery(task({ priorityMin: "80", priorityMax: "10" }), tctx()).ok).toBe(false);
    expect(buildTaskQuery(task({ priorityMin: "1.5" }), tctx()).ok).toBe(false);
  });
});

describe("tasks — history (POST /query/historic-task-instances)", () => {
  it("maps to HistoricTaskInstanceQueryRequest names", () => {
    const body = ok(
      buildHistoricTaskQuery(
        task({
          status: "completed",
          taskId: "t-1",
          name: "Appr%",
          businessKey: "BK",
          assignee: "kermit",
          candidateGroup: "sales",
          owner: "fozzie",
          priorityMin: "10",
          priorityMax: "20",
          createdAfter: "2026-01-01T00:00",
          createdBefore: "2026-01-02T00:00",
          dueAfter: "2026-01-03T00:00",
          dueBefore: "2026-01-04T00:00",
          variables: [
            v({ scope: "process", name: "a", value: "1" }),
            v({ scope: "task", name: "b", value: "2" }),
          ],
        }),
        tctx(),
      ),
    );
    expect(body).toMatchObject({
      finished: true,
      taskId: "t-1",
      taskNameLike: "Appr%",
      processBusinessKey: "BK",
      taskAssignee: "kermit",
      taskCandidateGroup: "sales",
      taskOwner: "fozzie",
      taskMinPriority: 10,
      taskMaxPriority: 20,
      taskCreatedAfter: new Date("2026-01-01T00:00").toISOString(),
      taskCreatedBefore: new Date("2026-01-02T00:00").toISOString(),
      dueDateAfter: new Date("2026-01-03T00:00").toISOString(),
      dueDateBefore: new Date("2026-01-04T00:00").toISOString(),
      processVariables: [{ name: "a", operation: "equals", value: "1", type: "string" }],
      taskVariables: [{ name: "b", operation: "equals", value: "2", type: "string" }],
    });
  });

  it("taskId works on history even for 6.7", () => {
    expect(
      ok(buildHistoricTaskQuery(task({ status: "all", taskId: "t-1" }), tctx({ caps: CAPS_67 })))
        .taskId,
    ).toBe("t-1");
  });

  it("unsupported on history: candidate user, Unassigned quick filter", () => {
    expect(buildHistoricTaskQuery(task({ status: "all", candidateUser: "gonzo" }), tctx()).ok).toBe(
      false,
    );
    expect(
      buildHistoricTaskQuery(task({ status: "all" }), tctx({ assigneeMode: "unassigned" })).ok,
    ).toBe(false);
    expect(
      ok(buildHistoricTaskQuery(task({ status: "all" }), tctx({ assigneeMode: "me" })))
        .taskAssignee,
    ).toBe("kermit");
  });

  it("buildAnyTaskQuery dispatches on status", () => {
    expect(buildAnyTaskQuery(task({ status: "completed" }), tctx()).target).toBe("historic-task");
    expect(buildAnyTaskQuery(task({ status: "suspended" }), tctx()).target).toBe("runtime-task");
    expect(ok(buildAnyTaskQuery(task({ status: "suspended" }), tctx()))).toMatchObject({
      active: false,
    });
  });
});

describe("reset", () => {
  it("empty filters produce the same body as a fresh query", () => {
    const filled = inst({ businessKey: "BK", variables: [v({ value: "x" })] });
    const reset = emptyInstanceFilters();
    expect(ok(buildProcessInstanceQuery(reset, ctx()))).toEqual(
      ok(buildProcessInstanceQuery(inst(), ctx())),
    );
    expect(ok(buildProcessInstanceQuery(filled, ctx()))).not.toEqual(
      ok(buildProcessInstanceQuery(reset, ctx())),
    );
  });
});
