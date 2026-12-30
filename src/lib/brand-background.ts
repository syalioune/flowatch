// SPDX-License-Identifier: Apache-2.0

/**
 * Company page background (Story 41.7, FR-69), and the helpers it shares with the
 * brand accent.
 *
 * Like the accent it is written as one stylesheet that follows `data-look` and
 * `data-theme` (Pattern P-007). A user's accent palette does not switch it off.
 */

import { contrastRatio, mix, rgb, toHex } from "./contrast";
import {
  type AccentConfig,
  type BackgroundConfig,
  type BackgroundEntry,
  getDeploymentConfig,
  LOG_PREFIX,
  LOOKS,
  type Look,
  type PerLook,
  THEMES,
  type Theme,
} from "./deployment-config";
import { LOOK_COLORS } from "./look-colors";

const AA = 4.5;
const WHITE = rgb("#fff");
const BLACK = rgb("#000");

/** Text, background and the words that name the pair in a warning. */
export type ColorPair = [label: string, text: string, background: string];

export function configuredEntries<Entry>(config: PerLook<Entry>) {
  return LOOKS.flatMap((look) =>
    THEMES.flatMap((theme) => {
      const entry = config[look]?.[theme];
      return entry ? [{ look, theme, entry }] : [];
    }),
  );
}

export function contrastWarnings(field: string, look: Look, theme: Theme, pairs: ColorPair[]) {
  return pairs.flatMap(([label, text, background]) => {
    const ratio = contrastRatio(rgb(text), rgb(background));
    if (ratio >= AA) return [];
    // Rounded down, so a failure never prints as 4.50.
    const shown = (Math.floor(ratio * 100) / 100).toFixed(2);
    return [`${field}: ${look} ${theme}, ${label}: ${shown}:1, needs ${AA}:1`];
  });
}

/** Log the warnings and write the stylesheet, replacing the one of an earlier call. */
export function applyBrandStyle(id: string, css: string, warnings: string[]): void {
  for (const warning of warnings) console.warn(`${LOG_PREFIX} ${warning}`);
  document.getElementById(id)?.remove();
  if (!css) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.append(style);
}

/** The configured page background, else the look's own. */
export function pageBackground(background: BackgroundConfig, look: Look, theme: Theme): string {
  return background[look]?.[theme]?.color ?? LOOK_COLORS[look][theme].bg;
}

/** Hex literals, so the browser and the contrast check see the same values. */
function surfacesOf(entry: BackgroundEntry, look: Look, theme: Theme) {
  const bg = rgb(entry.color);
  const fg = rgb(LOOK_COLORS[look][theme].fg);
  const light = theme === "light";
  return {
    page: toHex(bg),
    elev: toHex(light ? mix(WHITE, bg, 0.6) : mix(fg, bg, 0.04)),
    sunken: toHex(
      entry.sunken ? rgb(entry.sunken) : light ? mix(fg, bg, 0.04) : mix(BLACK, bg, 0.2),
    ),
    hover: toHex(mix(fg, bg, 0.06)),
    line: toHex(mix(fg, bg, 0.12)),
    lineStrong: toHex(mix(fg, bg, 0.25)),
  };
}

export function brandBackgroundCss(background: BackgroundConfig): string {
  return configuredEntries(background)
    .map(({ look, theme, entry }) => {
      const s = surfacesOf(entry, look, theme);
      return (
        `:root[data-look="${look}"][data-theme="${theme}"] ` +
        `{ --bg: ${s.page}; --bg-elev: ${s.elev}; --bg-sunken: ${s.sunken}; --bg-hover: ${s.hover}; ` +
        `--line: ${s.line}; --line-strong: ${s.lineStrong}; }`
      );
    })
    .join("\n");
}

export function brandBackgroundWarnings(
  background: BackgroundConfig,
  accent: AccentConfig,
): string[] {
  return configuredEntries(background).flatMap(({ look, theme, entry }) => {
    const colors = LOOK_COLORS[look][theme];
    const { page, elev, sunken } = surfacesOf(entry, look, theme);
    // Cards are the lightest resting surface, so the hardest one in a dark theme.
    const surfaces = [
      ["page", page],
      ["sidebar", sunken],
      ["card", elev],
    ] as const;
    const pairs = surfaces.flatMap(([name, surface]): ColorPair[] => [
      [`text on ${name} background`, colors.fg, surface],
      [`secondary text on ${name} background`, colors.fgSoft, surface],
      [`muted text on ${name} background`, colors.fgMute, surface],
    ]);
    // A configured accent is checked, and reported, by brand-accent.ts.
    if (!accent[look]?.[theme]) {
      pairs.push(["accent on page background", colors.accent, page]);
    }
    return contrastWarnings("brand.background", look, theme, pairs);
  });
}

/** Call once, after the configuration is loaded. A low-contrast background is still applied. */
export function applyBrandBackground(): void {
  const { accent, background } = getDeploymentConfig().brand;
  applyBrandStyle(
    "brand-background",
    brandBackgroundCss(background),
    brandBackgroundWarnings(background, accent),
  );
}
