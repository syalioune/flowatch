// SPDX-License-Identifier: Apache-2.0

/**
 * Vitest unit suite for src/lib/saved-connections.ts (Story 23.1 — FR-49).
 *
 * Pattern P-009: we do NOT vi.mock("../../api"). We exercise the real
 * `api.setConfig` path so the integration between setActiveConnection and
 * the in-memory cfg is verified end-to-end.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import { CONNECTION_TARGET_CHANGED, SAVED_CONNECTIONS_CHANGED } from "../nav-events";
import {
  addConnection,
  deleteConnection,
  getActiveConnection,
  loadConnections,
  normalizePrefix,
  STORAGE_KEY,
  saveConnections,
  setActiveConnection,
  updateConnection,
} from "../saved-connections";

const DEFAULTS = {
  baseUrl: "http://localhost:8080/flowable-rest/service",
  username: "rest-admin",
  password: "test",
  tenantId: "",
};

beforeEach(() => {
  api.setConfig(DEFAULTS);
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("loadConnections — migration", () => {
  it("empty localStorage → seeds one Default entry from DEFAULT_CFG", () => {
    const state = loadConnections();
    expect(state.schemaVersion).toBe(2); // Story 34.1: seeds born v2
    expect(state.connections).toHaveLength(1);
    expect(state.connections[0]?.label).toBe("Default");
    expect(state.connections[0]?.baseUrl).toBe(DEFAULTS.baseUrl);
    expect(state.activeId).toBe(state.connections[0]?.id);
  });

  it("corrupt JSON on the multi-key → migration fallback fires", () => {
    localStorage.setItem(STORAGE_KEY, "{bad json");
    expect(() => loadConnections()).not.toThrow();
    const state = loadConnections();
    expect(state.connections).toHaveLength(1);
  });

  it("missing schemaVersion → migration fallback fires", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ activeId: "x", connections: [] }));
    const state = loadConnections();
    expect(state.schemaVersion).toBe(2); // Story 34.1: seeds born v2
    expect(state.connections).toHaveLength(1);
  });

  it("valid persisted state → returned as-is, no migration", () => {
    const initial = loadConnections();
    const persisted = loadConnections();
    expect(persisted.activeId).toBe(initial.activeId);
    expect(persisted.connections[0]?.id).toBe(initial.connections[0]?.id);
  });

  it("missing key seeds a default state and persists it", () => {
    localStorage.removeItem(STORAGE_KEY);
    loadConnections();
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
  });
});

describe("addConnection", () => {
  it("appends a new entry with a uuid id + dispatches event + returns the entity", () => {
    loadConnections();
    const listener = vi.fn();
    window.addEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    const created = addConnection({
      label: "Staging",
      baseUrl: "http://staging/flowable-rest/service",
      username: "x",
      password: "y",
      tenantId: "",
    });
    window.removeEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    expect(created.id).toBeTruthy();
    expect(created.label).toBe("Staging");
    const state = loadConnections();
    expect(state.connections.find((c) => c.id === created.id)).toBeTruthy();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("throws on label collision (case-sensitive)", () => {
    loadConnections();
    expect(() =>
      addConnection({
        label: "Default",
        baseUrl: "http://x",
        username: "",
        password: "",
        tenantId: "",
      }),
    ).toThrowError(/Label 'Default' is already in use/);
  });
});

describe("updateConnection", () => {
  it("merges patch + persists + dispatches + returns the updated entity", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    const listener = vi.fn();
    window.addEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    const updated = updateConnection(id, { label: "Renamed", username: "bob" });
    window.removeEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    expect(updated.label).toBe("Renamed");
    expect(updated.username).toBe("bob");
    expect(loadConnections().connections[0]?.label).toBe("Renamed");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("throws on missing id", () => {
    loadConnections();
    expect(() => updateConnection("missing", { label: "x" })).toThrowError(/not found/);
  });

  it("throws on label collision with a different entry", () => {
    loadConnections();
    const second = addConnection({
      label: "Other",
      baseUrl: "http://x",
      username: "",
      password: "",
      tenantId: "",
    });
    expect(() => updateConnection(second.id, { label: "Default" })).toThrowError(
      /Label 'Default' is already in use/,
    );
  });

  it("same-entry no-op label is allowed", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    expect(() => updateConnection(id, { label: "Default" })).not.toThrow();
  });
});

describe("deleteConnection", () => {
  it("removes from list + persists + dispatches", () => {
    loadConnections();
    const added = addConnection({
      label: "Doomed",
      baseUrl: "http://x",
      username: "",
      password: "",
      tenantId: "",
    });
    const listener = vi.fn();
    window.addEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    deleteConnection(added.id);
    window.removeEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    expect(loadConnections().connections.find((c) => c.id === added.id)).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("throws when deleting the active connection", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    expect(state.activeId).toBe(id);
    expect(() => deleteConnection(id)).toThrowError(
      /Cannot delete the active connection. Switch active first./,
    );
  });

  it("throws on missing id", () => {
    loadConnections();
    expect(() => deleteConnection("nope")).toThrowError(/not found/);
  });
});

describe("setActiveConnection", () => {
  it("updates activeId + calls api.setConfig with the entity's cfg + dispatches", () => {
    loadConnections();
    const added = addConnection({
      label: "Prod",
      baseUrl: "http://prod/flowable-rest/service",
      username: "admin",
      password: "p",
      tenantId: "acme",
    });
    const listener = vi.fn();
    window.addEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    setActiveConnection(added.id);
    window.removeEventListener(SAVED_CONNECTIONS_CHANGED, listener);
    expect(loadConnections().activeId).toBe(added.id);
    const cfg = api.config();
    expect(cfg.baseUrl).toBe("http://prod/flowable-rest/service");
    expect(cfg.username).toBe("admin");
    expect(cfg.tenantId).toBe("acme");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("throws on missing id", () => {
    loadConnections();
    expect(() => setActiveConnection("missing")).toThrowError(/not found/);
  });
});

describe("getActiveConnection", () => {
  it("returns the active entry", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    const active = getActiveConnection();
    expect(active?.id).toBe(id);
  });

  it("returns null when activeId is null", () => {
    const state = loadConnections();
    state.activeId = null;
    saveConnections(state);
    expect(getActiveConnection()).toBeNull();
  });
});

describe("loadConnections — defensive narrowing of authStrategyConfig (Story 23.2)", () => {
  it("valid bearer config persists + parses back narrowed", () => {
    loadConnections();
    const added = addConnection({
      label: "BearerTest",
      baseUrl: "http://b/flowable-rest/service",
      username: "",
      password: "",
      tenantId: "",
      authStrategyConfig: { kind: "bearer", config: { token: "abc" } },
    });
    const state = loadConnections();
    const found = state.connections.find((c) => c.id === added.id);
    expect(found?.authStrategyConfig?.kind).toBe("bearer");
    if (found?.authStrategyConfig?.kind === "bearer") {
      expect(found.authStrategyConfig.config.token).toBe("abc");
    }
  });

  it("invalid persisted bearer config (empty token) silently drops to undefined", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    // Manually mutate localStorage to insert a corrupt config.
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
    raw.connections[0].authStrategyConfig = { kind: "bearer", config: { token: "" } };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
    const reread = loadConnections();
    const found = reread.connections.find((c) => c.id === id);
    expect(found?.authStrategyConfig).toBeUndefined();
  });

  it("unknown kind silently drops to undefined", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
    raw.connections[0].authStrategyConfig = { kind: "foo", config: {} };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
    const reread = loadConnections();
    const found = reread.connections.find((c) => c.id === id);
    expect(found?.authStrategyConfig).toBeUndefined();
  });

  it("non-object authStrategyConfig silently drops", () => {
    const state = loadConnections();
    const id = state.connections[0]?.id as string;
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
    raw.connections[0].authStrategyConfig = "not-an-object";
    localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
    const reread = loadConnections();
    const found = reread.connections.find((c) => c.id === id);
    expect(found?.authStrategyConfig).toBeUndefined();
  });
});

describe("saveConnections — quota error is silent", () => {
  it("setItem throw does not bubble", () => {
    const state = loadConnections();
    const setItem = localStorage.setItem.bind(localStorage);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => saveConnections(state)).not.toThrow();
    spy.mockRestore();
    // Restore should not be needed because we mocked the prototype method;
    // confirm subsequent writes work.
    setItem(STORAGE_KEY, JSON.stringify(state));
    expect(loadConnections().connections.length).toBeGreaterThan(0);
  });
});

// ── Story 34.1 — per-sub-app URI prefix overrides ─────────────────────────

describe("normalizePrefix", () => {
  it("returns undefined for null/undefined/empty/whitespace", () => {
    expect(normalizePrefix(undefined)).toBeUndefined();
    expect(normalizePrefix(null)).toBeUndefined();
    expect(normalizePrefix("")).toBeUndefined();
    expect(normalizePrefix("   ")).toBeUndefined();
  });

  it("returns undefined for non-string (corrupt shape)", () => {
    expect(normalizePrefix(42)).toBeUndefined();
    expect(normalizePrefix({ path: "/dmn" })).toBeUndefined();
    expect(normalizePrefix(["/dmn"])).toBeUndefined();
  });

  it("prepends a leading slash when absent", () => {
    expect(normalizePrefix("dmn-api")).toBe("/dmn-api");
  });

  it("preserves an existing leading slash", () => {
    expect(normalizePrefix("/dmn-api")).toBe("/dmn-api");
  });

  it("strips trailing slashes", () => {
    expect(normalizePrefix("/dmn-api/")).toBe("/dmn-api");
    expect(normalizePrefix("/dmn-api///")).toBe("/dmn-api");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizePrefix("  /dmn-api  ")).toBe("/dmn-api");
  });

  it("returns undefined for a slash-only value", () => {
    expect(normalizePrefix("/")).toBeUndefined();
    expect(normalizePrefix("///")).toBeUndefined();
  });

  it("accepts multi-segment paths", () => {
    expect(normalizePrefix("/flowable-rest/service")).toBe("/flowable-rest/service");
    expect(normalizePrefix("flowable-rest/service")).toBe("/flowable-rest/service");
    expect(normalizePrefix("/dmn-api/v2")).toBe("/dmn-api/v2");
  });
});

describe("loadConnections — v1 → v2 migration (Story 34.1)", () => {
  const seedV1 = (overrides: Record<string, unknown> = {}) => {
    const state = {
      schemaVersion: 1,
      activeId: "c1",
      connections: [
        {
          id: "c1",
          label: "Prod",
          baseUrl: "http://prod:8080/flowable-rest/service",
          username: "alice",
          password: "s3cret",
          tenantId: "acme",
          ...overrides,
        },
      ],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  };

  it("bumps schemaVersion 1 → 2 and leaves prefix fields undefined (zero behavior change)", () => {
    seedV1();
    const state = loadConnections();
    expect(state.schemaVersion).toBe(2);
    const c = state.connections[0];
    expect(c?.servicePath).toBeUndefined();
    expect(c?.dmnPath).toBeUndefined();
    expect(c?.cmmnPath).toBeUndefined();
    expect(c?.appPath).toBeUndefined();
  });

  it("is lossless — no connection or field is dropped", () => {
    seedV1();
    const c = loadConnections().connections[0];
    expect(c?.label).toBe("Prod");
    expect(c?.baseUrl).toBe("http://prod:8080/flowable-rest/service");
    expect(c?.username).toBe("alice");
    expect(c?.password).toBe("s3cret");
    expect(c?.tenantId).toBe("acme");
  });

  it("re-persists the migrated payload (next read is already v2)", () => {
    seedV1();
    loadConnections();
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect(persisted.schemaVersion).toBe(2);
  });

  it("is idempotent — loading an already-v2 payload is a no-op", () => {
    seedV1();
    const first = loadConnections();
    const second = loadConnections();
    expect(second).toEqual(first);
    expect(second.schemaVersion).toBe(2);
  });

  it("preserves a present authStrategyConfig across migration", () => {
    seedV1({
      authStrategyConfig: { kind: "bearer", config: { token: "tok123" } },
    });
    const c = loadConnections().connections[0];
    expect(c?.authStrategyConfig).toEqual({ kind: "bearer", config: { token: "tok123" } });
  });

  it("normalizes a present prefix field on load", () => {
    seedV1({ dmnPath: "custom-dmn/" });
    const c = loadConnections().connections[0];
    expect(c?.dmnPath).toBe("/custom-dmn");
  });

  it("keeps a string apiKey and silent-drops a corrupt one (connection survives)", () => {
    seedV1({ apiKey: "k" });
    expect(loadConnections().connections[0]?.apiKey).toBe("k");
    seedV1({ apiKey: 42 });
    const c = loadConnections().connections[0];
    expect(c?.id).toBe("c1");
    expect(c?.apiKey).toBeUndefined();
  });

  it("silent-drops a corrupt (non-string) prefix shape to undefined", () => {
    seedV1({ dmnPath: 42, appPath: { foo: 1 } });
    const c = loadConnections().connections[0];
    expect(c?.dmnPath).toBeUndefined();
    expect(c?.appPath).toBeUndefined();
  });
});

describe("addConnection / updateConnection — prefix fields (Story 34.1)", () => {
  it("addConnection persists provided prefix overrides", () => {
    const created = addConnection({
      label: "Custom",
      baseUrl: "http://x:8080/flowable-rest/service",
      tenantId: "",
      dmnPath: "/custom-dmn",
    });
    const reread = loadConnections().connections.find((c) => c.id === created.id);
    expect(reread?.dmnPath).toBe("/custom-dmn");
  });

  it("updateConnection tombstones a cleared prefix (undefined deletes the key)", () => {
    const created = addConnection({
      label: "Custom",
      baseUrl: "http://x:8080/flowable-rest/service",
      tenantId: "",
      dmnPath: "/custom-dmn",
    });
    updateConnection(created.id, { dmnPath: undefined });
    const reread = loadConnections().connections.find((c) => c.id === created.id);
    expect(reread?.dmnPath).toBeUndefined();
    expect(Object.hasOwn(reread ?? {}, "dmnPath")).toBe(false);
  });
});

describe("setActiveConnection — propagates prefixes into cfg (Story 34.1)", () => {
  it("active connection's dmnPath lands in api.config()", () => {
    const created = addConnection({
      label: "Custom",
      baseUrl: "http://x:8080/flowable-rest/service",
      tenantId: "",
      dmnPath: "/custom-dmn",
    });
    setActiveConnection(created.id);
    expect(api.config().dmnPath).toBe("/custom-dmn");
  });

  it("switching to a connection without overrides clears the prior cfg prefix", () => {
    const custom = addConnection({
      label: "Custom",
      baseUrl: "http://x:8080/flowable-rest/service",
      tenantId: "",
      dmnPath: "/custom-dmn",
    });
    const plain = addConnection({
      label: "Plain",
      baseUrl: "http://y:8080/flowable-rest/service",
      tenantId: "",
    });
    setActiveConnection(custom.id);
    expect(api.config().dmnPath).toBe("/custom-dmn");
    setActiveConnection(plain.id);
    expect(api.config().dmnPath).toBeUndefined();
  });
});

describe("updateConnection — CONNECTION_TARGET_CHANGED (Story 40.14)", () => {
  type Patch = Parameters<typeof updateConnection>[1];
  const basic = (username: string, password: string): Patch => ({
    username,
    password,
    authStrategyConfig: { kind: "basic", config: { username, password } },
  });
  const bearer = (token: string): Patch => ({
    username: undefined,
    password: undefined,
    authStrategyConfig: { kind: "bearer", config: { token } },
  });
  /** Event names dispatched by `patch`, in order, with the id of the target event. */
  const eventsOf = (id: string, patch: Patch) => {
    const seen: string[] = [];
    const onTarget = (e: Event) => seen.push(`target ${(e as CustomEvent).detail.id}`);
    const onChange = () => seen.push("changed");
    window.addEventListener(CONNECTION_TARGET_CHANGED, onTarget);
    window.addEventListener(SAVED_CONNECTIONS_CHANGED, onChange);
    updateConnection(id, patch);
    window.removeEventListener(CONNECTION_TARGET_CHANGED, onTarget);
    window.removeEventListener(SAVED_CONNECTIONS_CHANGED, onChange);
    return seen;
  };
  // The seeded default connection: Basic, without authStrategyConfig.
  const seeded = () => loadConnections().connections[0]?.id as string;

  it.each<[string, Patch]>([
    ["URL", { baseUrl: "http://other/service" }],
    ["service path", { servicePath: "/other-service" }],
    ["username", basic("bob", DEFAULTS.password)],
    ["password", basic(DEFAULTS.username, "changed")],
    ["API key", { apiKey: "k" }],
    ["auth kind", bearer("t")],
  ])("fires before the generic event for a new %s", (_, patch) => {
    const id = seeded();
    expect(eventsOf(id, patch)).toEqual([`target ${id}`, "changed"]);
  });

  it.each<[string, Patch]>([
    ["label", { label: "Renamed" }],
    ["tenant", { tenantId: "acme" }],
    ["a trailing slash in the URL", { baseUrl: `${DEFAULTS.baseUrl}/` }],
    ["a service path that the URL already ends with", { servicePath: "/service" }],
    ["sub-app paths", { dmnPath: "/dmn", cmmnPath: "/cmmn", appPath: "/app" }],
    [
      "label from the Edit modal, which adds the same Basic config",
      { label: "Renamed", ...basic(DEFAULTS.username, DEFAULTS.password) },
    ],
    ["cleared optional fields that were already empty", { servicePath: undefined, apiKey: "" }],
  ])("does not fire for %s", (_, patch) => {
    expect(eventsOf(seeded(), patch)).toEqual(["changed"]);
  });

  it("applies a new target of the active connection at once, and only of that one", () => {
    const id = seeded();
    setActiveConnection(id);
    updateConnection(id, { baseUrl: "http://edited/service/", ...basic("bob", "pw") });
    expect(api.config()).toMatchObject({
      baseUrl: "http://edited/service",
      username: "bob",
      password: "pw",
    });
    const other = addConnection({
      label: "Other",
      baseUrl: "http://other/service",
      tenantId: "",
    });
    updateConnection(other.id, { baseUrl: "http://other2/service" });
    expect(api.config().baseUrl).toBe("http://edited/service");
  });

  it("compares Bearer and OIDC settings by value", () => {
    const id = seeded();
    updateConnection(id, bearer("one"));
    expect(eventsOf(id, bearer("one"))).toEqual(["changed"]);
    expect(eventsOf(id, bearer("two"))).toHaveLength(2);
    const oidc = (clientId: string): Patch => ({
      authStrategyConfig: {
        kind: "oidc",
        config: { issuer: "https://idp.test", clientId, scopes: ["openid"] },
      },
    });
    expect(eventsOf(id, oidc("a"))).toHaveLength(2);
    expect(eventsOf(id, oidc("a"))).toEqual(["changed"]);
    expect(eventsOf(id, oidc("b"))).toHaveLength(2);
  });
});
