// SPDX-License-Identifier: Apache-2.0

/**
 * Engine capabilities, variable coercion, active-filter chips and the
 * in-memory filter store (isolation + no persistence).
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../../../api";
import { addConnection, setActiveConnection, updateConnection } from "../../saved-connections";
import { instanceChips, removeFilterChip, taskChips } from "../active-filters";
import { capabilitiesFor, parseEngineVersion, versionAtLeast } from "../engine-capabilities";
import {
  clearFilterSessions,
  clearListViews,
  getFilterSession,
  getListView,
  setListView,
  subscribeFilterSessions,
  updateFilterSession,
} from "../filter-store";
import { resolveListView } from "../list-search";
import { emptyInstanceFilters, emptyTaskFilters } from "../query-builders";
import {
  coerceVariableValue,
  operatorsForType,
  operatorUnsupportedReason,
  scopesForTarget,
  type VariableCondition,
} from "../variables";

describe("engine capabilities", () => {
  it("parses engine versions", () => {
    expect(parseEngineVersion("6.7.3-SNAPSHOT")).toMatchObject({ major: 6, minor: 7, patch: 3 });
    expect(parseEngineVersion("7.2.0")).toMatchObject({ major: 7, minor: 2, patch: 0 });
    expect(parseEngineVersion("garbage")).toBeNull();
    expect(versionAtLeast(parseEngineVersion("7.0.1"), [7, 0, 1])).toBe(true);
    expect(versionAtLeast(parseEngineVersion("7.0.0"), [7, 0, 1])).toBe(false);
  });

  it("6.7.x baseline vs 7.2", () => {
    expect(capabilitiesFor("6.7.3-SNAPSHOT")).toMatchObject({
      runtimeTaskIdFilter: false,
      processDefinitionLikeFilters: false,
      runtimeProcessSortBusinessKey: false,
      runtimeTaskSortAssigneeOwner: false,
    });
    expect(capabilitiesFor("7.2.0")).toMatchObject({
      runtimeTaskIdFilter: true,
      processDefinitionLikeFilters: true,
      runtimeProcessSortBusinessKey: true,
      runtimeTaskSortAssigneeOwner: true,
    });
  });

  it("unknown version → conservative baseline", () => {
    expect(capabilitiesFor(null)).toMatchObject({ version: null, runtimeTaskIdFilter: false });
  });
});

describe("variable operators / coercion", () => {
  it("operators per type", () => {
    expect(operatorsForType("boolean")).toEqual(["equals", "notEquals"]);
    expect(operatorsForType("integer")).not.toContain("like");
    expect(operatorsForType("string")).toContain("likeIgnoreCase");
  });

  it("endpoint-specific operator support", () => {
    expect(operatorUnsupportedReason("historic-process", "notEqualsIgnoreCase")).toBeTruthy();
    expect(operatorUnsupportedReason("runtime-process", "notEqualsIgnoreCase")).toBeNull();
    expect(scopesForTarget("runtime-process")).toEqual(["process"]);
    expect(scopesForTarget("historic-task")).toEqual(["process", "task"]);
  });

  it("coerces to JSON types", () => {
    expect(coerceVariableValue("integer", " 34 ")).toEqual({ ok: true, value: 34 });
    expect(coerceVariableValue("integer", "0")).toEqual({ ok: true, value: 0 });
    expect(coerceVariableValue("double", "-1.5e3")).toEqual({ ok: true, value: -1500 });
    expect(coerceVariableValue("boolean", "false")).toEqual({ ok: true, value: false });
    expect(coerceVariableValue("string", " keep spaces ")).toEqual({
      ok: true,
      value: " keep spaces ",
    });
    expect(coerceVariableValue("string", "").ok).toBe(false);
    expect(coerceVariableValue("double", "").ok).toBe(false);
  });
});

describe("active filter chips", () => {
  it("lists only non-default filters, incl. variables; the bar shows Completed itself", () => {
    const f = {
      ...emptyInstanceFilters(),
      businessKey: "BK",
      status: "completed" as const,
      variables: [
        {
          id: "a",
          scope: "process" as const,
          name: "amount",
          operator: "greaterThan" as const,
          type: "double" as const,
          value: "1000",
        },
        {
          id: "b",
          scope: "process" as const,
          name: "",
          operator: "equals" as const,
          type: "string" as const,
          value: "",
        },
      ],
    };
    const chips = instanceChips(f);
    expect(chips.map((c) => c.key)).toEqual(["businessKey", "variables.a"]);
    for (const status of ["active", "suspended"] as const) {
      expect(instanceChips({ ...emptyInstanceFilters(), status })).toHaveLength(1);
      expect(taskChips({ ...emptyTaskFilters(), status })).toHaveLength(1);
    }
    expect(instanceChips({ ...emptyInstanceFilters(), status: "all" })).toEqual([]);
    for (const status of ["completed", "all"] as const) {
      expect(taskChips({ ...emptyTaskFilters(), status })).toEqual([]);
    }
    expect(instanceChips(emptyInstanceFilters())).toEqual([]);
    expect(taskChips(emptyTaskFilters())).toEqual([]);
  });

  it("removing a chip clears just that filter", () => {
    const f = {
      ...emptyInstanceFilters(),
      businessKey: "BK",
      startedBy: "kermit",
      status: "completed" as const,
      variables: [
        {
          id: "a",
          scope: "process" as const,
          name: "x",
          operator: "equals" as const,
          type: "string" as const,
          value: "1",
        },
      ],
    };
    expect(removeFilterChip(f, "businessKey", emptyInstanceFilters)).toMatchObject({
      businessKey: "",
      startedBy: "kermit",
    });
    expect(removeFilterChip(f, "variables.a", emptyInstanceFilters).variables).toEqual([]);
    expect(removeFilterChip(f, "status", emptyInstanceFilters).status).toBe("running");
  });
});

describe("filter store", () => {
  beforeEach(() => {
    clearFilterSessions();
    clearListViews();
    api.setConfig({ tenantId: "" });
  });
  afterEach(() => api.setConfig({ tenantId: "" }));

  it("isolates sessions per tenant", () => {
    updateFilterSession("instances", emptyInstanceFilters, (s) => ({
      ...s,
      applied: { ...s.applied, businessKey: "BK" },
    }));
    expect(getFilterSession("instances", emptyInstanceFilters).applied.businessKey).toBe("BK");
    api.setConfig({ tenantId: "acme" });
    expect(getFilterSession("instances", emptyInstanceFilters).applied.businessKey).toBe("");
    api.setConfig({ tenantId: "" });
    expect(getFilterSession("instances", emptyInstanceFilters).applied.businessKey).toBe("BK");
  });

  it("a new connection target drops that connection's sessions and views only", () => {
    const conn = (label: string) =>
      addConnection({
        label,
        baseUrl: `http://${label}`,
        username: "u",
        password: "p",
        tenantId: "",
      });
    const [a, b] = [conn("drop-a"), conn("drop-b")];
    const fill = () => {
      updateFilterSession("instances", emptyInstanceFilters, (s) => ({
        ...s,
        applied: { ...s.applied, businessKey: "BK" },
      }));
      updateFilterSession("tasks", emptyTaskFilters, (s) => ({
        ...s,
        draft: { ...s.draft, name: "T" },
      }));
      setListView("instances", { page: 3, size: 50, sort: "", order: "desc" });
    };
    const kept = () => [
      getFilterSession("instances", emptyInstanceFilters).applied.businessKey,
      getFilterSession("tasks", emptyTaskFilters).draft.name,
      getListView("instances")?.page,
    ];
    for (const c of [a, b]) {
      setActiveConnection(c.id);
      for (const tenantId of ["", "acme"]) {
        api.setConfig({ tenantId });
        fill();
      }
    }
    updateConnection(a.id, { label: "drop-a2", tenantId: "t" });
    setActiveConnection(a.id);
    api.setConfig({ tenantId: "acme" });
    expect(kept()).toEqual(["BK", "T", 3]);

    let emitted = 0;
    const unsubscribe = subscribeFilterSessions(() => emitted++);
    updateConnection(a.id, { baseUrl: "http://elsewhere" });
    unsubscribe();
    expect(emitted).toBeGreaterThan(0);
    for (const tenantId of ["", "acme"]) {
      api.setConfig({ tenantId });
      expect(kept()).toEqual(["", "", undefined]);
    }
    setActiveConnection(b.id);
    for (const tenantId of ["", "acme"]) {
      api.setConfig({ tenantId });
      expect(kept()).toEqual(["BK", "T", 3]);
    }
  });

  it("never writes filter values to storage or the URL", () => {
    const before = {
      ls: JSON.stringify({ ...localStorage }),
      ss: JSON.stringify({ ...sessionStorage }),
      url: window.location.href,
    };
    updateFilterSession("tasks", emptyTaskFilters, (s) => ({
      ...s,
      applied: {
        ...s.applied,
        variables: [
          {
            id: "a",
            scope: "process",
            name: "iban",
            operator: "equals",
            type: "string",
            value: "DE-SECRET",
          } as VariableCondition,
        ],
      },
    }));
    expect(JSON.stringify({ ...localStorage })).toBe(before.ls);
    expect(JSON.stringify({ ...sessionStorage })).toBe(before.ss);
    expect(window.location.href).toBe(before.url);
    expect(JSON.stringify({ ...localStorage })).not.toContain("DE-SECRET");
  });

  it("list view: URL wins, otherwise the remembered view, otherwise defaults", () => {
    expect(resolveListView("instances", {})).toEqual({
      page: 1,
      size: 50,
      sort: "",
      order: "desc",
    });
    expect(resolveListView("instances", { page: 3, sort: "businessKey", order: "asc" })).toEqual({
      page: 3,
      size: 50,
      sort: "businessKey",
      order: "asc",
    });
    // back-link without search params restores the last view
    expect(resolveListView("instances", {})).toMatchObject({ page: 3, sort: "businessKey" });
  });

  it("list view: an unknown ?sort= falls back to the default and is never remembered", () => {
    const known = ["startTime", "businessKey"];
    expect(resolveListView("instances", { sort: "bogus" }, known).sort).toBe("");
    // the bad key was not persisted: a plain visit does not restore it
    expect(resolveListView("instances", {}, known).sort).toBe("");
    expect(resolveListView("instances", { sort: "businessKey" }, known).sort).toBe("businessKey");
  });
});
