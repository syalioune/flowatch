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
const NO_ASSETS = {
  showName: true,
  logo: { light: null, dark: null },
  favicon: null,
  accent: {},
  background: {},
};
const ACME = { name: "Acme", ...NO_ASSETS };
const url = (path: string) => new URL(path, `${window.location.origin}/brand/`).href;
const repo = (path: string) => readFileSync(resolve(__dirname, "../../..", path), "utf8");
const name = () => mod.getDeploymentConfig().brand.name;
const warnings = () => warn.mock.calls.map((c) => String(c[0]));

/** The six Flowatch accents as `brand.accent` writes them, read from tokens.css. */
function tokenAccents() {
  const css = repo("src/styles/tokens.css");
  const entry = (look: string, theme: string) => {
    const start = css.indexOf(`html[data-look="${look}"][data-theme="${theme}"] {`);
    const block = css.slice(start, css.indexOf("}", start));
    const token = (n: string) =>
      (block.match(new RegExp(`--${n}:\\s*([^;]+);`))?.[1] ?? "")
        .replace(/\s+/g, " ")
        .replace(/\( | \)/g, (m) => m.trim())
        .trim();
    return { color: token("accent"), on: token("accent-fg"), soft: token("accent-soft") };
  };
  return Object.fromEntries(
    ["editorial", "terminal", "industrial"].map((look) => [
      look,
      { light: entry(look, "light"), dark: entry(look, "dark") },
    ]),
  );
}

const ASSETS = ["flowatch-mark-light.svg", "flowatch-mark-dark.svg", "flowatch-favicon.svg"];

describe("shipped file (Pattern P-008 guard)", () => {
  it("equals the defaults plus the shipped assets and parses without warnings", () => {
    const shipped: unknown = JSON.parse(repo("public/brand/flowatch.config.json"));
    // The shipped file leaves `background` out (Story 41.7).
    const { background, ...brand } = mod.DEFAULT_DEPLOYMENT_CONFIG.brand;
    expect(background).toEqual({});
    expect(shipped).toEqual({
      ...mod.DEFAULT_DEPLOYMENT_CONFIG,
      brand: {
        ...brand,
        ...mod.SHIPPED_BRAND_ASSETS,
        accent: tokenAccents(),
      },
    });
    expect(mod.parseDeploymentConfig(shipped).warnings).toEqual([]);
  });

  it.each(ASSETS)("public/brand/%s is byte-identical to branding/", (file) => {
    expect(repo(`public/brand/${file}`)).toBe(repo(`branding/${file}`));
  });

  it.each(ASSETS)("%s has fixed colours and an SPDX line", (file) => {
    const svg = repo(`branding/${file}`);
    expect(svg).not.toMatch(/var\(|currentColor|prefers-color-scheme/);
    expect(svg).toContain("SPDX-License-Identifier: Apache-2.0");
  });

  it.each([
    ["light", `:root {`],
    ["dark", `[data-theme="dark"]`],
  ])("the %s mark uses the editorial --fg and --accent", (theme, selector) => {
    const tokens = repo("src/styles/tokens.css");
    const block = tokens.slice(tokens.indexOf(selector));
    const token = (n: string) => block.match(new RegExp(`--${n}:\\s*(oklch\\([^)]*\\))`))?.[1];
    const svg = repo(`branding/flowatch-mark-${theme}.svg`);
    expect([...new Set(svg.match(/oklch\([^)]*\)/g))]).toEqual([token("fg"), token("accent")]);
  });
});

describe("parseDeploymentConfig", () => {
  it("applies a valid name, trimmed", () => {
    expect(mod.parseDeploymentConfig({ brand: { name: "  Acme Workflow " } })).toEqual({
      config: { brand: { name: "Acme Workflow", ...NO_ASSETS }, defaults: BUILT_IN },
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
    expect(result.config).toEqual({ brand: ACME, defaults: BUILT_IN });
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
    expect(result.config).toEqual({ brand: ACME, defaults: BUILT_IN });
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

describe("parseDeploymentConfig brand assets (Story 41.4)", () => {
  const brand = (value: Record<string, unknown>) => mod.parseDeploymentConfig({ brand: value });

  it.each(["a.svg", "./a.svg", "../a.svg", "/img/a.png"])("resolves %s from /brand/", (path) => {
    const { config, warnings } = brand({ logo: { light: path, dark: path }, favicon: path });
    expect(config.brand.logo).toEqual({ light: url(path), dark: url(path) });
    expect(config.brand.favicon).toBe(url(path));
    expect(warnings).toEqual([]);
  });

  it("accepts an absolute URL on the own origin", () => {
    const own = `${window.location.origin}/x/a.svg`;
    expect(brand({ favicon: own }).config.brand.favicon).toBe(own);
  });

  it.each([
    ["another origin", "https://cdn.example.com/s3cret.svg"],
    ["protocol-relative", "//cdn.example.com/s3cret.svg"],
    ["backslashes", "\\\\cdn.example.com\\s3cret.svg"],
    ["data:", "data:image/svg+xml,s3cret"],
    ["javascript:", "javascript:alert('s3cret')"],
    ["blob: on the own origin", `blob:${window.location.origin}/s3cret`],
    ["unparsable", "http://[s3cret"],
    ["empty", ""],
    ["blank", "   "],
    ["a number", 42],
    ["null", null],
  ])("rejects %s with one warning per field, without the value", (_label, value) => {
    const { config, warnings } = brand({ logo: { dark: value }, favicon: value });
    expect(config.brand).toMatchObject({ logo: { light: null, dark: null }, favicon: null });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/^brand\.logo\.dark: /);
    expect(warnings[1]).toMatch(/^brand\.favicon: /);
    expect(warnings.join()).not.toContain("s3cret");
  });

  it.each(["light", "dark"])("uses a lone %s logo for both themes", (theme) => {
    const { config, warnings } = brand({ logo: { [theme]: "a.svg" } });
    expect(config.brand.logo).toEqual({ light: url("a.svg"), dark: url("a.svg") });
    expect(warnings).toEqual([]);
  });

  it("fills a rejected logo with the valid one", () => {
    const { config, warnings } = brand({ logo: { light: "//x/a.svg", dark: "d.svg" } });
    expect(config.brand.logo).toEqual({ light: url("d.svg"), dark: url("d.svg") });
    expect(warnings).toHaveLength(1);
  });

  it.each(["a.svg", ["a.svg"], null])("rejects a logo that is not an object: %j", (logo) => {
    const { config, warnings } = brand({ logo });
    expect(config.brand.logo).toEqual({ light: null, dark: null });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^brand\.logo: /);
  });

  it("names an unknown logo key", () => {
    expect(brand({ logo: { lite: "a.svg" } }).warnings).toEqual([
      "brand.logo.lite: unknown field, ignored",
    ]);
  });

  it.each([
    [{ light: "//x/a.svg", dark: "data:," }],
    ["a.svg"],
  ])("shows the name when every logo is rejected: %j", (logo) => {
    expect(brand({ showName: false, logo }).config.brand.showName).toBe(true);
  });

  it("shows the name when the only logo key is misspelled", () => {
    const { config } = brand({ showName: false, logo: { lite: "a.svg" } });
    expect(config.brand.showName).toBe(true);
  });

  it("keeps showName false without a logo, or with a valid one", () => {
    expect(brand({ showName: false }).config.brand.showName).toBe(false);
    expect(brand({ showName: false, favicon: "//x" }).config.brand.showName).toBe(false);
    const oneValid = brand({ showName: false, logo: { light: "a.svg", dark: "//x" } });
    expect(oneValid.config.brand.showName).toBe(false);
  });

  it("warns for a showName that is not a boolean", () => {
    const { config, warnings } = brand({ showName: "false" });
    expect(config.brand.showName).toBe(true);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^brand\.showName: /);
  });

  it("does not mutate the bundled defaults", () => {
    brand({ logo: { light: "a.svg" } });
    expect(mod.DEFAULT_DEPLOYMENT_CONFIG.brand.logo).toEqual({ light: null, dark: null });
  });
});

describe("parseDeploymentConfig accent (Story 41.5)", () => {
  const parse = (accent: unknown) => {
    const { config, warnings } = mod.parseDeploymentConfig({ brand: { accent } });
    return { accent: config.brand.accent, warnings };
  };
  const BLUE = { color: "#0052cc", on: "#ffffff", soft: "#eef" };
  const PALE_IN = { color: "#6ea8ff", on: "#0b1a33" };
  const PALE = { ...PALE_IN, soft: null };
  const perLook = (entry: object) => ({ editorial: entry, terminal: entry, industrial: entry });

  it("applies an entry per theme to all three looks", () => {
    expect(parse({ light: BLUE, dark: PALE_IN })).toEqual({
      accent: perLook({ light: BLUE, dark: PALE }),
      warnings: [],
    });
  });

  it("lets one look override all looks, per entry and not per field", () => {
    const own = { color: "oklch(80% 0.15 200)" };
    const { accent, warnings } = parse({ light: BLUE, terminal: { light: own } });
    expect(accent.terminal).toEqual({ light: { ...own, on: null, soft: null } });
    expect(accent.editorial).toEqual({ light: BLUE });
    expect(warnings).toEqual([]);
  });

  it("leaves a theme without an accent out", () => {
    expect(parse({ dark: PALE_IN }).accent).toEqual(perLook({ dark: PALE }));
    expect(parse({ terminal: { dark: PALE_IN } }).accent).toEqual({ terminal: { dark: PALE } });
    expect(parse({}).accent).toEqual({});
  });

  it.each([
    "#000",
    "#0052CC",
    "oklch(80% 0.15 200)",
    "oklch(0.8 0 200deg)",
    "  #000 ",
  ])("accepts %j", (color) => {
    const { accent, warnings } = parse({ light: { color } });
    expect(accent.editorial?.light?.color).toBe(color.trim());
    expect(warnings).toEqual([]);
  });

  it.each([
    "#ffff",
    "#ffffff80",
    "oklch(50% 0.1 20 / 50%)",
    "red",
    "var(--s3cret)",
    "#000; } s3cret {",
    42,
    null,
  ])("rejects the colour %j in every field, without the value", (value) => {
    const color = parse({ light: { color: value, on: "#fff" } });
    expect(color.accent).toEqual({});
    expect(color.warnings).toEqual([
      "brand.accent.light.color: expected a hex or oklch() colour, ignoring the entry",
    ]);
    const rest = parse({ terminal: { dark: { color: "#000", on: value, soft: value } } });
    expect(rest.accent).toEqual({ terminal: { dark: { color: "#000", on: null, soft: null } } });
    expect(rest.warnings).toEqual([
      "brand.accent.terminal.dark.on: expected a hex or oklch() colour, ignored",
      "brand.accent.terminal.dark.soft: expected a hex or oklch() colour, ignored",
    ]);
  });

  it("falls back to all looks when a look's entry has no usable colour", () => {
    const { accent, warnings } = parse({ light: BLUE, terminal: { light: { on: "#000" } } });
    expect(accent.terminal).toEqual({ light: BLUE });
    expect(warnings).toEqual([
      "brand.accent.terminal.light.color: expected a hex or oklch() colour, ignoring the entry",
    ]);
  });

  it.each([
    [{ terminl: {} }, "brand.accent.terminl: unknown field, ignored"],
    [
      { terminal: { dark: { color: "#000", colour: "#000" } } },
      "brand.accent.terminal.dark.colour: unknown field, ignored",
    ],
    [{ terminal: { drak: {} } }, "brand.accent.terminal.drak: unknown field, ignored"],
    ["#000", "brand.accent: expected an object, using the defaults"],
    [{ light: "#000" }, "brand.accent.light: expected an object, using the defaults"],
    [{ terminal: null }, "brand.accent.terminal: expected an object, using the defaults"],
    [
      { terminal: { dark: [] } },
      "brand.accent.terminal.dark: expected an object, using the defaults",
    ],
  ])("reports %j", (accent, warning) => {
    expect(parse(accent).warnings).toEqual([warning]);
  });

  it("does not mutate the bundled defaults", () => {
    parse({ light: BLUE });
    expect(mod.DEFAULT_DEPLOYMENT_CONFIG.brand.accent).toEqual({});
  });
});

describe("parseDeploymentConfig background (Story 41.7)", () => {
  const parse = (background: unknown) => {
    const { config, warnings } = mod.parseDeploymentConfig({ brand: { background } });
    return { background: config.brand.background, warnings };
  };
  const WHITE = { color: "#ffffff", sunken: null };

  it("applies an entry to all looks, and one look's entry over it", () => {
    const own = { color: "#fafafa", sunken: "#eeeeee" };
    expect(parse({ light: { color: "#ffffff" }, editorial: { light: own } })).toEqual({
      background: {
        editorial: { light: own },
        terminal: { light: WHITE },
        industrial: { light: WHITE },
      },
      warnings: [],
    });
  });

  it("drops an entry without a usable colour and applies the next level", () => {
    const result = parse({ light: { color: "#ffffff" }, terminal: { light: { color: "white" } } });
    expect(result.background.terminal).toEqual({ light: WHITE });
    expect(result.warnings).toEqual([
      "brand.background.terminal.light.color: expected a hex or oklch() colour, ignoring the entry",
    ]);
  });

  it("ignores an invalid `sunken`", () => {
    const result = parse({ terminal: { light: { color: "#ffffff", sunken: null } } });
    expect(result.background).toEqual({ terminal: { light: WHITE } });
    expect(result.warnings).toEqual([
      "brand.background.terminal.light.sunken: expected a hex or oklch() colour, ignored",
    ]);
  });

  it.each([
    [{ light: "#fff" }, "brand.background.light: expected an object, using the defaults"],
    [
      { light: { color: "#fff", soft: "#eee" } },
      "brand.background.light.soft: unknown field, ignored",
    ],
  ])("reports %j", (background, warning) => {
    expect(parse(background).warnings).toEqual([warning]);
  });

  it("reports a misspelled section", () => {
    expect(mod.parseDeploymentConfig({ brand: { backgroud: {} } }).warnings).toEqual([
      "brand.backgroud: unknown field, ignored",
    ]);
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
