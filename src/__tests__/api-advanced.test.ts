// SPDX-License-Identifier: Apache-2.0

/**
 * Wiring of the advanced wrappers (src/api-advanced.ts): each one must funnel
 * through request() with the right verb, path, body and abort signal.
 * Per Pattern P-009 the mock lives at window.fetch, never on the module.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_LOG, api } from "../api";

let fetchMock: ReturnType<typeof vi.fn>;

const ok = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => {
  API_LOG.length = 0;
  api.setConfig({
    baseUrl: "http://localhost:8080/flowable-rest/service",
    username: "rest-admin",
    // gitguardian:ignore - test fixture, not a real secret
    password: "test",
    tenantId: "",
  });
  fetchMock = vi.fn(async () => ok({ data: [], total: 0, start: 0, size: 0 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, init };
};

describe("advanced api wrappers", () => {
  it.each([
    ["queryProcessInstances", "/query/process-instances"],
    ["queryHistoricProcessInstances", "/query/historic-process-instances"],
    ["queryTasks", "/query/tasks"],
    ["queryHistoricTasks", "/query/historic-task-instances"],
  ] as const)("%s POSTs the body to %s and forwards the abort signal", async (name, path) => {
    const ctl = new AbortController();
    await api[name]({ start: 0, size: 5 }, ctl.signal);
    const { url, init } = lastCall();
    expect(url).toContain(path);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ start: 0, size: 5 });
    expect(init.signal).toBe(ctl.signal);
  });

  it("listExecutions GETs /runtime/executions with params", async () => {
    await api.listExecutions({ processInstanceId: "p1", size: 10 });
    const { url, init } = lastCall();
    expect(init.method).toBe("GET");
    expect(url).toContain("/runtime/executions?");
    expect(url).toContain("processInstanceId=p1");
  });

  it("migrateProcessInstance POSTs the migration document", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
    const doc = {
      toProcessDefinitionId: "def:2:x",
      activityMappings: [{ fromActivityId: "a", toActivityId: "b" }],
    };
    await api.migrateProcessInstance("inst-1", doc);
    const { url, init } = lastCall();
    expect(url).toContain("/runtime/process-instances/inst-1/migrate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(doc);
  });

  it("listTaskIdentityLinks GETs the task's identity links (bare array)", async () => {
    fetchMock.mockResolvedValueOnce(ok([{ type: "candidate", userId: "u1" }]));
    const links = await api.listTaskIdentityLinks("t1");
    expect(lastCall().url).toContain("/runtime/tasks/t1/identitylinks");
    expect(links).toEqual([{ type: "candidate", userId: "u1" }]);
  });

  it("listSuspendedJobs GETs /management/suspended-jobs", async () => {
    await api.listSuspendedJobs({ size: 3 });
    const { url, init } = lastCall();
    expect(init.method).toBe("GET");
    expect(url).toContain("/management/suspended-jobs?");
  });

  it("logs the calls through the Inspector funnel", async () => {
    await api.queryTasks({});
    expect(API_LOG.some((e) => e.path.includes("/query/tasks"))).toBe(true);
  });
});
