// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

type Module = typeof import("../deployment-config");

let mod: Module;
let warn: MockInstance<typeof console.warn>;

beforeEach(async () => {
  vi.resetModules();
  mod = await import("../deployment-config");
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (body: string, status = 200) => {
  const stub = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status }));
  vi.stubGlobal("fetch", stub);
  return stub;
};
const BUILT_IN = { look: "editorial", theme: "light", density: "regular", showEndpoints: true };
const name = () => mod.getDeploymentConfig().brand.name;
const warnings = () => warn.mock.calls.map((c) => String(c[0]));

describe("shipped file (Pattern P-008 guard)", () => {
  it("equals the bundled defaults and parses without warnings", () => {
    const path = resolve(__dirname, "../../../public/brand/flowatch.config.json");
    const shipped: unknown = JSON.parse(readFileSync(path, "utf8"));
    expect(shipped).toEqual(mod.DEFAULT_DEPLOYMENT_CONFIG);
    expect(mod.parseDeploymentConfig(shipped).warnings).toEqual([]);
  });
});

describe("parseDeploymentConfig", () => {
  it("applies a valid name, trimmed", () => {
    expect(mod.parseDeploymentConfig({ brand: { name: "  Acme Workflow " } })).toEqual({
      config: { brand: { name: "Acme Workflow" }, defaults: BUILT_IN },
      warnings: [],
    });
  });

  it.each([{}, { brand: {} }])("uses the default silently when omitted: %j", (raw) => {
    expect(mod.parseDeploymentConfig(raw)).toEqual({
      config: mod.DEFAULT_DEPLOYMENT_CONFIG,
      warnings: [],
    });
  });

  it.each([
    [{ brand: { name: 42 } }, "brand.name"],
    [{ brand: { name: "" } }, "brand.name"],
    [{ brand: { name: "   " } }, "brand.name"],
    [{ brand: { name: null } }, "brand.name"],
    [{ brand: null }, "brand"],
    [{ brand: "Acme" }, "brand"],
    [{ brand: ["Acme"] }, "brand"],
  ])("warns once and keeps the default for %j", (raw, path) => {
    const result = mod.parseDeploymentConfig(raw);
    expect(result.config).toEqual(mod.DEFAULT_DEPLOYMENT_CONFIG);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(new RegExp(`^${path}: `));
  });

  it.each([
    [["Acme"]],
    ["Acme"],
    [null],
    [3],
  ])("rejects a root that is not an object: %j", (raw) => {
    const result = mod.parseDeploymentConfig(raw);
    expect(result.config).toEqual(mod.DEFAULT_DEPLOYMENT_CONFIG);
    expect(result.warnings).toHaveLength(1);
  });

  it("names each unknown field and still applies the valid ones", () => {
    const result = mod.parseDeploymentConfig({
      accent: "x",
      brand: { name: "Acme", nmae: "s3cret" },
    });
    expect(result.config).toEqual({ brand: { name: "Acme" }, defaults: BUILT_IN });
    expect(result.warnings).toEqual([
      "accent: unknown field, ignored",
      "brand.nmae: unknown field, ignored",
    ]);
  });
});

describe("parseDeploymentConfig defaults (Story 41.3)", () => {
  it.each([
    ["look", "editorial"],
    ["look", "terminal"],
    ["look", "industrial"],
    ["theme", "light"],
    ["theme", "dark"],
    ["density", "compact"],
    ["density", "regular"],
    ["density", "comfy"],
    ["showEndpoints", true],
    ["showEndpoints", false],
  ])("applies %s = %j silently, without brand", (key, value) => {
    const result = mod.parseDeploymentConfig({ defaults: { [key]: value } });
    expect(result.config.defaults).toEqual({ ...BUILT_IN, [key]: value });
    expect(result.warnings).toEqual([]);
  });

  it.each([
    ["look", "neon"],
    ["theme", "Dark"],
    ["density", 2],
    ["showEndpoints", "false"],
    ["showEndpoints", null],
  ])("warns once and keeps the built-in value for %s = %j", (key, value) => {
    const result = mod.parseDeploymentConfig({ defaults: { [key]: value } });
    expect(result.config.defaults).toEqual(BUILT_IN);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(new RegExp(`^defaults\\.${key}: `));
  });

  it("names an unknown field and applies the valid ones", () => {
    const result = mod.parseDeploymentConfig({ defaults: { accent: "cobalt", theme: "dark" } });
    expect(result.config.defaults).toEqual({ ...BUILT_IN, theme: "dark" });
    expect(result.warnings).toEqual(["defaults.accent: unknown field, ignored"]);
  });

  it.each([null, "dark", ["dark"]])("rejects defaults that are not an object: %j", (defaults) => {
    const result = mod.parseDeploymentConfig({ brand: { name: "Acme" }, defaults });
    expect(result.config).toEqual({ brand: { name: "Acme" }, defaults: BUILT_IN });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/^defaults: /);
  });

  it("applies defaults next to an invalid brand", () => {
    const result = mod.parseDeploymentConfig({ brand: "Acme", defaults: { theme: "dark" } });
    expect(result.config.defaults.theme).toBe("dark");
    expect(result.warnings).toHaveLength(1);
  });

  it("does not mutate the bundled defaults", () => {
    mod.parseDeploymentConfig({ defaults: { theme: "dark" } });
    expect(mod.DEFAULT_DEPLOYMENT_CONFIG.defaults).toEqual(BUILT_IN);
  });
});

describe("loadDeploymentConfig", () => {
  it("returns the defaults before loading", () => {
    expect(name()).toBe("Flowatch");
  });

  it("requests the absolute same-origin path and applies the file", async () => {
    const stub = answer('{"brand":{"name":"Acme Workflow"}}');
    await mod.loadDeploymentConfig();
    expect(stub.mock.calls[0]?.[0]).toBe("/brand/flowatch.config.json");
    expect(stub.mock.calls[0]?.[1]).toMatchObject({ cache: "no-cache", mode: "same-origin" });
    expect(name()).toBe("Acme Workflow");
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns once per bad field, with the file name and without the value", async () => {
    answer('{"brand":{"name":"Acme","nmae":"s3cret"},"logo":"x"}');
    await mod.loadDeploymentConfig();
    expect(name()).toBe("Acme");
    expect(warnings()).toEqual([
      "[flowatch] flowatch.config.json: logo: unknown field, ignored",
      "[flowatch] flowatch.config.json: brand.nmae: unknown field, ignored",
    ]);
  });

  it("is silent on 404", async () => {
    answer("not found", 404);
    await expect(mod.loadDeploymentConfig()).resolves.toBeUndefined();
    expect(name()).toBe("Flowatch");
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["500", '{"brand":{"name":"Acme"}}', 500],
    ["invalid JSON", "{ s3cret", 200],
    ["an HTML page", "<!doctype html><html></html>", 200],
  ])("warns once and keeps the defaults on %s", async (_label, body, status) => {
    answer(body, status);
    await expect(mod.loadDeploymentConfig()).resolves.toBeUndefined();
    expect(name()).toBe("Flowatch");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnings()[0]).not.toContain("s3cret");
  });

  it("warns once on a network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(mod.loadDeploymentConfig()).resolves.toBeUndefined();
    expect(name()).toBe("Flowatch");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  /** A promise that only settles when the request is aborted. */
  const untilAborted = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });

  it.each([
    ["headers", (_url: string, init?: RequestInit) => untilAborted(init?.signal)],
    [
      "body",
      async (_url: string, init?: RequestInit) => ({
        ok: true,
        status: 200,
        text: () => untilAborted(init?.signal),
      }),
    ],
  ])("gives up after 1 second on slow %s", async (_label, impl) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(impl));
    let done = false;
    const load = mod.loadDeploymentConfig().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await load;
    expect(name()).toBe("Flowatch");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnings()[0]).toContain("timed out");
  });
});
