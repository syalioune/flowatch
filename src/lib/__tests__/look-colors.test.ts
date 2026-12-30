// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LOOKS, THEMES } from "../deployment-config";
import { LOOK_COLORS } from "../look-colors";

describe("LOOK_COLORS (Pattern P-008 guard)", () => {
  const css = readFileSync(resolve(__dirname, "../../styles/tokens.css"), "utf8");

  it.each(
    LOOKS.flatMap((look) => THEMES.map((theme) => [look, theme] as const)),
  )("matches tokens.css for %s %s", (look, theme) => {
    const start = css.indexOf(`html[data-look="${look}"][data-theme="${theme}"] {`);
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("}", start));
    const token = (n: string) =>
      block
        .match(new RegExp(`--${n}:\\s*([^;]+);`))?.[1]
        ?.replace(/\s+/g, " ")
        .replace(/\( | \)/g, (m) => m.trim());
    expect(LOOK_COLORS[look][theme]).toEqual({
      bg: token("bg"),
      fg: token("fg"),
      fgSoft: token("fg-soft"),
      fgMute: token("fg-mute"),
      accent: token("accent"),
      accentFg: token("accent-fg"),
    });
  });
});
