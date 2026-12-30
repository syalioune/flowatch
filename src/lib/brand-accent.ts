// SPDX-License-Identifier: Apache-2.0

/**
 * Company accent colour (Story 41.5, FR-68).
 *
 * The configured accent is written as one stylesheet, not as inline styles, so it
 * follows the `data-look` / `data-theme` attributes (Pattern P-007). A user's
 * palette sets `data-accent`, which switches these rules off.
 */

import { contrastRatio, parseColor, type Srgb, toHex } from "./contrast";
import {
  type AccentConfig,
  type AccentEntry,
  getDeploymentConfig,
  LOG_PREFIX,
  LOOKS,
  type Look,
  THEMES,
  type Theme,
} from "./deployment-config";

/** Copies of tokens.css values, guarded by a test: all six are checked at startup. */
export const LOOK_COLORS: Record<Look, Record<Theme, Record<"bg" | "fg" | "accentFg", string>>> = {
  editorial: {
    light: { bg: "oklch(98.2% 0.005 80)", fg: "oklch(22% 0.01 60)", accentFg: "#fff" },
    dark: { bg: "oklch(18% 0.005 80)", fg: "oklch(95% 0.005 80)", accentFg: "oklch(18% 0.02 30)" },
  },
  terminal: {
    light: { bg: "oklch(98% 0 0)", fg: "oklch(20% 0 0)", accentFg: "#fff" },
    dark: {
      bg: "oklch(13% 0.005 260)",
      fg: "oklch(96% 0.005 260)",
      accentFg: "oklch(14% 0.02 260)",
    },
  },
  industrial: {
    light: { bg: "oklch(97% 0.008 240)", fg: "oklch(20% 0.02 250)", accentFg: "#fff" },
    dark: {
      bg: "oklch(16% 0.012 250)",
      fg: "oklch(94% 0.01 250)",
      accentFg: "oklch(15% 0.03 250)",
    },
  },
};

/** Share of the accent in a derived `--accent-soft`. */
const SOFT_SHARE: Record<Theme, number> = { light: 0.12, dark: 0.18 };
const AA = 4.5;

function rgb(value: string): Srgb {
  const parsed = parseColor(value);
  // Unreachable: the configuration parser and the guard test admit valid colours only.
  if (!parsed) throw new Error("unsupported colour");
  return parsed;
}

/** A hex literal, so the browser and the contrast check see the same value. */
function softOf(entry: AccentEntry, look: Look, theme: Theme): string {
  if (entry.soft !== null) return entry.soft;
  const accent = rgb(entry.color);
  const bg = rgb(LOOK_COLORS[look][theme].bg);
  const share = SOFT_SHARE[theme];
  const mix = (k: keyof Srgb) => Math.round(share * accent[k] + (1 - share) * bg[k]);
  return toHex({ r: mix("r"), g: mix("g"), b: mix("b") });
}

function configured(accent: AccentConfig) {
  return LOOKS.flatMap((look) =>
    THEMES.flatMap((theme) => {
      const entry = accent[look]?.[theme];
      return entry ? [{ look, theme, entry }] : [];
    }),
  );
}

export function brandAccentCss(accent: AccentConfig): string {
  return configured(accent)
    .map(({ look, theme, entry }) => {
      const fg = entry.on === null ? "" : ` --accent-fg: ${entry.on};`;
      return (
        `:root[data-look="${look}"][data-theme="${theme}"]:not([data-accent]) ` +
        `{ --accent: ${entry.color}; --accent-soft: ${softOf(entry, look, theme)};${fg} }`
      );
    })
    .join("\n");
}

export function brandAccentWarnings(accent: AccentConfig): string[] {
  return configured(accent).flatMap(({ look, theme, entry }) => {
    const { bg, fg, accentFg } = LOOK_COLORS[look][theme];
    const pairs: [string, string, string][] = [
      ["text on accent", entry.on ?? accentFg, entry.color],
      ["accent on page background", entry.color, bg],
      ["text on soft background", fg, softOf(entry, look, theme)],
    ];
    return pairs.flatMap(([pair, text, background]) => {
      const ratio = contrastRatio(rgb(text), rgb(background));
      if (ratio >= AA) return [];
      // Rounded down, so a failure never prints as 4.50.
      const shown = (Math.floor(ratio * 100) / 100).toFixed(2);
      return [`brand.accent: ${look} ${theme}, ${pair}: ${shown}:1, needs ${AA}:1`];
    });
  });
}

/** Call once, after the configuration is loaded. A low-contrast accent is still applied. */
export function applyBrandAccent(): void {
  const { accent } = getDeploymentConfig().brand;
  for (const warning of brandAccentWarnings(accent)) console.warn(`${LOG_PREFIX} ${warning}`);
  document.getElementById("brand-accent")?.remove();
  const css = brandAccentCss(accent);
  if (!css) return;
  const style = document.createElement("style");
  style.id = "brand-accent";
  style.textContent = css;
  document.head.append(style);
}
