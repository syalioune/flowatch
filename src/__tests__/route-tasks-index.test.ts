// SPDX-License-Identifier: Apache-2.0

/**
 * Unit suite for the `/tasks` route loader (Story 11.1 AC-1 / AC-6 +
 * advanced server-side filtering). The engine is mocked at the HTTP layer
 * (Pattern P-009); assertions target the outgoing request bodies.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { resetEngineCapabilitiesCache } from "../lib/filters/engine-capabilities";
import {
  clearFilterSessions,
  clearListViews,
  updateFilterSession,
} from "../lib/filters/filter-store";
import { FilterValidationError } from "../lib/filters/list-search";
import { emptyTaskFilters, type TaskFilters } from "../lib/filters/query-builders";
import { loadTasks } from "../routes/tasks/index";

const BASE = "http://engine.test/flowable-rest/service";
let engineVersion = "7.2.0";
let fetchMock: ReturnType<typeof vi.fn>;

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const queryCalls = () =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).includes("/query/"))
    .map(([url, init]) => ({
      url: String(url),
      method: (init as RequestInit).method,
      body: JSON.parse(String((init as RequestInit).body)),
    }));

const applyFilters = (patch: Partial<TaskFilters>) =>
  updateFilterSession("tasks", emptyTaskFilters, (s) => ({
    ...s,
    applied: { ...emptyTaskFilters(), ...patch },
  }));

const DEFAULT_BODY = { start: 0, size: 50, sort: "createTime", order: "desc" };

beforeEach(() => {
  engineVersion = "7.2.0";
  api.setConfig({ baseUrl: BASE, username: "rest-admin", password: "p", tenantId: "" });
  resetEngineCapabilitiesCache();
  clearFilterSessions();
  clearListViews();
  fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/management/engine")) return json({ version: engineVersion });
    if (url.includes("/query/")) return json({ data: [], total: 0, start: 0, size: 50 });
    return new Response("not mocked", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  // Drain the loader's deferred AC-6 toast so it cannot leak into the next test.
  await new Promise((r) => setTimeout(r, 0));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  api.setConfig({ username: "rest-admin", tenantId: "" });
});

describe("/tasks route loader", () => {
  it("AC-1 me-with-username: assignee=<username>", async () => {
    await loadTasks("me");
    expect(queryCalls()).toEqual([
      {
        url: `${BASE}/query/tasks`,
        method: "POST",
        body: { ...DEFAULT_BODY, assignee: "rest-admin" },
      },
    ]);
  });

  it("AC-1 me-without-username: degrades to all (no assignee, no unassigned)", async () => {
    api.setConfig({ username: "" });
    await loadTasks("me");
    const body = queryCalls()[0]?.body;
    expect(body).toEqual(DEFAULT_BODY);
    expect(body).not.toHaveProperty("assignee");
    expect(body).not.toHaveProperty("unassigned");
  });

  it("AC-6 me-without-username: dispatches the warning toast at loader time", async () => {
    vi.useFakeTimers();
    const events: CustomEvent[] = [];
    const h = (e: Event) => events.push(e as CustomEvent);
    window.addEventListener("app:toast", h);
    try {
      api.setConfig({ username: "  " });
      const p = loadTasks("me");
      vi.runAllTimers();
      vi.useRealTimers();
      await p;
      expect(events.some((e) => /No username configured/.test(e.detail?.text ?? ""))).toBe(true);
    } finally {
      vi.useRealTimers();
      window.removeEventListener("app:toast", h);
    }
  });

  it("AC-6 me-with-username: does NOT dispatch the warning toast", async () => {
    const events: Event[] = [];
    const h = (e: Event) => events.push(e);
    window.addEventListener("app:toast", h);
    await loadTasks("me");
    await new Promise((r) => setTimeout(r, 0));
    window.removeEventListener("app:toast", h);
    expect(events).toHaveLength(0);
  });

  it("AC-1 unassigned: unassigned=true", async () => {
    await loadTasks("unassigned");
    expect(queryCalls()[0]?.body).toEqual({ ...DEFAULT_BODY, unassigned: true });
  });

  it("AC-1 all: paging + sort only", async () => {
    await loadTasks("all");
    expect(queryCalls()[0]?.body).toEqual(DEFAULT_BODY);
  });

  it("tasks by process instance id + process variable + task variable", async () => {
    applyFilters({
      processInstanceId: "pi-42",
      variables: [
        {
          id: "a",
          scope: "process",
          name: "customerCode",
          operator: "equals",
          type: "string",
          value: "GRUBER",
        },
        {
          id: "b",
          scope: "task",
          name: "approved",
          operator: "equals",
          type: "boolean",
          value: "true",
        },
      ],
    });
    await loadTasks("all", { page: 2, size: 25, sort: "priority", order: "asc" });
    expect(queryCalls()[0]?.body).toEqual({
      start: 25,
      size: 25,
      sort: "priority",
      order: "asc",
      processInstanceId: "pi-42",
      processInstanceVariables: [
        { name: "customerCode", operation: "equals", value: "GRUBER", type: "string" },
      ],
      taskVariables: [{ name: "approved", operation: "equals", value: true, type: "boolean" }],
    });
  });

  it("status Completed → POST /query/historic-task-instances (taskAssignee for Mine)", async () => {
    applyFilters({ status: "completed", businessKey: "BK" });
    const data = await loadTasks("me");
    const q = queryCalls()[0];
    expect(q?.url).toBe(`${BASE}/query/historic-task-instances`);
    expect(q?.body).toEqual({
      start: 0,
      size: 50,
      sort: "startTime",
      order: "desc",
      finished: true,
      processBusinessKey: "BK",
      taskAssignee: "rest-admin",
    });
    expect(data.target).toBe("historic-task");
  });

  it("Unassigned + history is rejected (engine has no such filter) — nothing sent", async () => {
    applyFilters({ status: "all" });
    await expect(loadTasks("unassigned")).rejects.toBeInstanceOf(FilterValidationError);
    expect(queryCalls()).toEqual([]);
  });

  it("Task ID on a 6.7 engine is rejected for open tasks, accepted on 7.2", async () => {
    engineVersion = "6.7.3-SNAPSHOT";
    applyFilters({ taskId: "t-1" });
    await expect(loadTasks("all")).rejects.toThrow(/7\.0\.1/);
    expect(queryCalls()).toEqual([]);

    engineVersion = "7.2.0";
    resetEngineCapabilitiesCache();
    await loadTasks("all");
    expect(queryCalls()[0]?.body.taskId).toBe("t-1");
  });
});
