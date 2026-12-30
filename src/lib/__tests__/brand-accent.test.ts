// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { brandAccentCss as css, brandAccentWarnings as warningsFor } from "../brand-accent";
import { parseColor, toHex } from "../contrast";
import { type AccentConfig, LOOKS, parseDeploymentConfig, THEMES } from "../deployment-config";
import { LOOK_COLORS } from "../look-colors";

const repo = (path: string) => readFileSync(resolve(__dirname, "../../..", path), "utf8");
const COMBINATIONS = LOOKS.flatMap((look) => THEMES.map((theme) => [look, theme] as const));
const shipped = parseDeploymentConfig(JSON.parse(repo("public/brand/flowatch.config.json"))).config
  .brand.accent;

const brandAccentCss = (accent: AccentConfig) => css(accent, {});
const brandAccentWarnings = (accent: AccentConfig) => warningsFor(accent, {});

describe("with a configured background (Story 41.7)", () => {
  const background = { terminal: { light: { color: "#ffffff", sunken: null } } };
  const accent = { color: "#000091", on: "#ffffff", soft: null };

  it("derives `soft` from it, in its look and theme only", () => {
    const config = { terminal: { light: accent }, editorial: { light: accent } };
    const [editorial, terminal] = css(config, background).split("\n");
    expect(terminal).toContain("--accent-soft: #e0e0f2;");
    expect(editorial).not.toContain("--accent-soft: #e0e0f2;");
  });

  it("checks the accent against it", () => {
    const dark = { terminal: { light: { color: "#000000", sunken: null } } };
    expect(warningsFor({ terminal: { light: accent } }, background)).toEqual([]);
    expect(warningsFor({ terminal: { light: accent } }, dark)[0]).toMatch(
      /^brand\.accent: terminal light, accent on page background: /,
    );
  });
});

describe("brandAccentCss", () => {
  const entry = { color: "#0052cc", on: "#ffffff", soft: "#ddeeff" };

  it("is empty without an accent", () => {
    expect(brandAccentCss({})).toBe("");
  });

  it("writes one rule per configured look × theme, off while a palette is active", () => {
    expect(brandAccentCss({ terminal: { dark: entry } })).toBe(
      ':root[data-look="terminal"][data-theme="dark"]:not([data-accent]) ' +
        "{ --accent: #0052cc; --accent-soft: #ddeeff; --accent-fg: #ffffff; }",
    );
    expect(brandAccentCss(shipped).split("\n")).toHaveLength(6);
  });

  it("keeps the look's --accent-fg when `on` is missing", () => {
    const css = brandAccentCss({ editorial: { light: { ...entry, on: null } } });
    expect(css).not.toContain("--accent-fg");
  });

  it.each([
    ["light", 0.12],
    ["dark", 0.18],
  ] as const)("derives `soft` for a %s theme from the accent and --bg", (theme, share) => {
    const css = brandAccentCss({ editorial: { [theme]: { ...entry, soft: null } } });
    const accent = parseColor(entry.color);
    const bg = parseColor(LOOK_COLORS.editorial[theme].bg);
    if (!accent || !bg) throw new Error("unparsable colour");
    const mix = (k: "r" | "g" | "b") => Math.round(share * accent[k] + (1 - share) * bg[k]);
    expect(css).toContain(`--accent-soft: ${toHex({ r: mix("r"), g: mix("g"), b: mix("b") })};`);
  });
});

describe("brandAccentWarnings", () => {
  it("is silent for the shipped values", () => {
    expect(brandAccentWarnings(shipped)).toEqual([]);
  });

  const good = (look: (typeof LOOKS)[number], theme: (typeof THEMES)[number]) => {
    const value = shipped[look]?.[theme];
    if (!value) throw new Error("missing shipped accent");
    return value;
  };
  const only = (
    look: (typeof LOOKS)[number],
    theme: (typeof THEMES)[number],
    change: Partial<{ color: string; on: string | null; soft: string | null }>,
  ): AccentConfig => ({ [look]: { [theme]: { ...good(look, theme), ...change } } });

  describe.each(COMBINATIONS)("%s %s", (look, theme) => {
    const light = theme === "light";

    it("passes with a readable accent, with or without `on` and `soft`", () => {
      expect(brandAccentWarnings(only(look, theme, { on: null, soft: null }))).toEqual([]);
    });

    it.each([
      ["text on accent", { on: good(look, theme).color }],
      [
        "accent on page background",
        light ? { color: "#eeeeee", on: "#000000" } : { color: "#222222", on: "#ffffff" },
      ],
      ["text on soft background", { soft: light ? "#222222" : "#eeeeee" }],
    ])("warns once for %s", (pair, change) => {
      const warnings = brandAccentWarnings(only(look, theme, change));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(
        new RegExp(`^brand\\.accent: ${look} ${theme}, ${pair}: \\d+\\.\\d\\d:1, needs 4\\.5:1$`),
      );
    });
  });

  it("checks the look's --accent-fg when `on` is missing", () => {
    const warnings = brandAccentWarnings(
      only("editorial", "light", { color: "#eeeeee", on: null }),
    );
    expect(warnings[0]).toContain("text on accent");
  });

  it("rounds the ratio down, so a failure never prints as the threshold", () => {
    // #777777 on white is 4.478:1.
    const warnings = brandAccentWarnings(
      only("terminal", "light", { color: "#ffffff", on: "#777777" }),
    );
    expect(warnings[0]).toBe("brand.accent: terminal light, text on accent: 4.47:1, needs 4.5:1");
  });
});

describe("applyBrandAccent", () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    vi.resetModules();
    document.head.innerHTML = "";
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const load = async (accent: unknown) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ brand: { accent } }))),
    );
    const config = await import("../deployment-config");
    await config.loadDeploymentConfig();
    vi.unstubAllGlobals();
    return import("../brand-accent");
  };
  const styles = () => document.head.querySelectorAll("style#brand-accent");

  it("adds one stylesheet, replaced on a second call", async () => {
    const { applyBrandAccent } = await load({ light: { color: "#0052cc" } });
    applyBrandAccent();
    applyBrandAccent();
    expect(styles()).toHaveLength(1);
    expect(styles()[0]?.textContent).toContain("--accent: #0052cc;");
    expect(warn).not.toHaveBeenCalled();
  });

  it("adds nothing without an accent", async () => {
    const { applyBrandAccent } = await load(undefined);
    applyBrandAccent();
    expect(styles()).toHaveLength(0);
  });

  it("applies a low-contrast accent and warns with the file name", async () => {
    const { applyBrandAccent } = await load({ editorial: { light: { color: "#eeeeee" } } });
    applyBrandAccent();
    expect(styles()[0]?.textContent).toContain("--accent: #eeeeee;");
    expect(warn.mock.calls[0]?.[0]).toMatch(
      /^\[flowatch\] flowatch\.config\.json: brand\.accent: editorial light, /,
    );
  });
});
