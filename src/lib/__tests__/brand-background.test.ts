// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { brandBackgroundCss, brandBackgroundWarnings } from "../brand-background";
import { contrastRatio, rgb } from "../contrast";
import { LOOKS, THEMES } from "../deployment-config";
import { LOOK_COLORS } from "../look-colors";

const COMBINATIONS = LOOKS.flatMap((look) => THEMES.map((theme) => [look, theme] as const));
const WHITE = { color: "#ffffff", sunken: null };
const DSFR_DARK = { color: "#161616", sunken: null };

describe("brandBackgroundCss", () => {
  it("is empty without a background", () => {
    expect(brandBackgroundCss({})).toBe("");
  });

  it("derives neutral light surfaces from white, also while a palette is active", () => {
    expect(brandBackgroundCss({ terminal: { light: WHITE } })).toBe(
      ':root[data-look="terminal"][data-theme="light"] ' +
        "{ --bg: #ffffff; --bg-elev: #ffffff; --bg-sunken: #f6f6f6; --bg-hover: #f1f1f1; " +
        "--line: #e3e3e3; --line-strong: #c5c5c5; }",
    );
  });

  it("lightens cards and hover and darkens the sidebar in a dark theme", () => {
    expect(brandBackgroundCss({ editorial: { dark: DSFR_DARK } })).toBe(
      ':root[data-look="editorial"][data-theme="dark"] ' +
        "{ --bg: #161616; --bg-elev: #1f1f1f; --bg-sunken: #121212; --bg-hover: #232323; " +
        "--line: #303030; --line-strong: #4d4c4b; }",
    );
  });

  it("uses a configured `sunken` and still derives the others", () => {
    const css = brandBackgroundCss({ terminal: { light: { ...WHITE, sunken: "#eeeeee" } } });
    expect(css).toContain("--bg-elev: #ffffff; --bg-sunken: #eeeeee; --bg-hover: #f1f1f1;");
  });
});

describe("derived borders", () => {
  it.each(COMBINATIONS)("stay visible on cards for %s %s", (look, theme) => {
    const css = brandBackgroundCss({ [look]: { [theme]: theme === "light" ? WHITE : DSFR_DARK } });
    const token = (n: string) => rgb(css.match(new RegExp(`--${n}: (#[0-9a-f]{6});`))?.[1] ?? "");
    // The looks' own borders have 1.15:1 to 1.39:1 on cards, strong ones 1.72:1 to 2.00:1.
    expect(contrastRatio(token("line"), token("bg-elev"))).toBeGreaterThan(1.15);
    expect(contrastRatio(token("line-strong"), token("bg-elev"))).toBeGreaterThan(1.6);
  });
});

describe("brandBackgroundCss colour format", () => {
  it("writes the page as hex too, so that it matches the derived surfaces", () => {
    const css = brandBackgroundCss({
      terminal: { light: { color: "oklch(100% 0 0)", sunken: null } },
    });
    expect(css).toContain("--bg: #ffffff; --bg-elev: #ffffff;");
  });
});

describe("brandBackgroundWarnings", () => {
  describe.each(COMBINATIONS)("%s %s", (look, theme) => {
    const neutral = theme === "light" ? WHITE : DSFR_DARK;

    it("is silent for the look's own background and for the DSFR one", () => {
      const own = { color: LOOK_COLORS[look][theme].bg, sunken: null };
      expect(brandBackgroundWarnings({ [look]: { [theme]: own } }, {})).toEqual([]);
      expect(brandBackgroundWarnings({ [look]: { [theme]: neutral } }, {})).toEqual([]);
    });

    it("names each unreadable pair on a mid-grey page", () => {
      const grey = { color: "#777777", sunken: neutral.color };
      const warnings = brandBackgroundWarnings({ [look]: { [theme]: grey } }, {});
      expect(warnings).toContainEqual(
        expect.stringMatching(
          new RegExp(
            `^brand\\.background: ${look} ${theme}, muted text on page background: \\d\\.\\d\\d:1, needs 4\\.5:1$`,
          ),
        ),
      );
      expect(warnings.join()).not.toContain("sidebar");
    });
  });

  it("reports every failing pair once, with its own ratio", () => {
    const grey = { color: "#777777", sunken: null };
    const found = brandBackgroundWarnings({ terminal: { light: grey } }, {}).map((w) =>
      w.replace("brand.background: terminal light, ", "").replace(":1, needs 4.5:1", ""),
    );
    expect(found).toEqual([
      "text on page background: 4.04",
      "secondary text on page background: 1.66",
      "muted text on page background: 1.22",
      "text on sidebar background: 3.81",
      "secondary text on sidebar background: 1.57",
      "muted text on sidebar background: 1.15",
      "muted text on card background: 3.31",
      "accent on page background: 1.09",
    ]);
  });

  it("reports a dark page that is readable itself but whose cards are not", () => {
    const entry = { color: "#222222", sunken: null };
    const warnings = brandBackgroundWarnings({ editorial: { dark: entry } }, {});
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("editorial dark, muted text on card background: ");
  });

  it("checks the sidebar separately", () => {
    const entry = { ...WHITE, sunken: "#777777" };
    const warnings = brandBackgroundWarnings({ terminal: { light: entry } }, {});
    expect(warnings.length).toBeGreaterThan(0);
    for (const warning of warnings) expect(warning).toContain("on sidebar background");
  });

  it("leaves a configured accent to the accent check", () => {
    const background = { terminal: { light: { color: "#777777", sunken: "#ffffff" } } };
    const accent = { terminal: { light: { color: "#000091", on: null, soft: null } } };
    expect(brandBackgroundWarnings(background, {}).join()).toContain("accent on page");
    expect(brandBackgroundWarnings(background, accent).join()).not.toContain("accent on page");
  });
});

describe("applyBrandBackground", () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    vi.resetModules();
    document.head.innerHTML = "";
    vi.restoreAllMocks();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const load = async (background: unknown, accent?: unknown) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ brand: { background, accent } }))),
    );
    const config = await import("../deployment-config");
    await config.loadDeploymentConfig();
    vi.unstubAllGlobals();
    return import("../brand-background");
  };
  const styles = () => document.head.querySelectorAll("style#brand-background");

  it("adds one stylesheet, replaced on a second call", async () => {
    const { applyBrandBackground } = await load({ light: { color: "#ffffff" } });
    applyBrandBackground();
    applyBrandBackground();
    expect(styles()).toHaveLength(1);
    expect(styles()[0]?.textContent?.split("\n")).toHaveLength(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it("works with a configured accent: tint from the page, accent reported once", async () => {
    const accent = { terminal: { light: { color: "#000091", on: "#ffffff" } } };
    const apply = async (color: string) => {
      const { applyBrandBackground } = await load({ terminal: { light: { color } } }, accent);
      const { applyBrandAccent } = await import("../brand-accent");
      applyBrandBackground();
      applyBrandAccent();
    };
    await apply("#ffffff");
    expect(document.getElementById("brand-accent")?.textContent).toContain(
      "--accent-soft: #e0e0f2;",
    );
    expect(warn).not.toHaveBeenCalled();

    vi.resetModules();
    await apply("#777777");
    const reported = warn.mock.calls
      .map((c) => String(c[0]))
      .filter((w) => w.includes("accent on"));
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain("brand.accent: terminal light, accent on page background: ");
  });

  it("adds nothing without a background", async () => {
    const { applyBrandBackground } = await load(undefined);
    applyBrandBackground();
    expect(styles()).toHaveLength(0);
  });

  it("applies an unreadable background and warns with the file name", async () => {
    const { applyBrandBackground } = await load({ editorial: { light: { color: "#777777" } } });
    applyBrandBackground();
    expect(styles()[0]?.textContent).toContain("--bg: #777777;");
    expect(warn.mock.calls[0]?.[0]).toMatch(
      /^\[flowatch\] flowatch\.config\.json: brand\.background: editorial light, /,
    );
  });
});
