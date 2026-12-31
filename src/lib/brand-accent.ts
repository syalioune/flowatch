// SPDX-License-Identifier: Apache-2.0

/**
 * Company accent colour (Story 41.5, FR-68).
 *
 * The configured accent is written as one stylesheet, not as inline styles, so it
 * follows the `data-look` / `data-theme` attributes (Pattern P-007). A user's
 * palette sets `data-accent`, which switches these rules off.
 */

import {
  applyBrandStyle,
  configuredEntries,
  contrastWarnings,
  pageBackground,
} from "./brand-background";
import { mix, rgb, toHex } from "./contrast";
import {
  type AccentConfig,
  type AccentEntry,
  type BackgroundConfig,
  getDeploymentConfig,
  type Theme,
} from "./deployment-config";
import { LOOK_COLORS } from "./look-colors";

/** Share of the accent in a derived `--accent-soft`. */
const SOFT_SHARE: Record<Theme, number> = { light: 0.12, dark: 0.18 };

/** A hex literal, so the browser and the contrast check see the same value. */
function softOf(entry: AccentEntry, pageBg: string, theme: Theme): string {
  return entry.soft ?? toHex(mix(rgb(entry.color), rgb(pageBg), SOFT_SHARE[theme]));
}

export function brandAccentCss(accent: AccentConfig, background: BackgroundConfig): string {
  return configuredEntries(accent)
    .map(({ look, theme, entry }) => {
      const soft = softOf(entry, pageBackground(background, look, theme), theme);
      const fg = entry.on === null ? "" : ` --accent-fg: ${entry.on};`;
      return (
        `:root[data-look="${look}"][data-theme="${theme}"]:not([data-accent]) ` +
        `{ --accent: ${entry.color}; --accent-soft: ${soft};${fg} }`
      );
    })
    .join("\n");
}

export function brandAccentWarnings(accent: AccentConfig, background: BackgroundConfig): string[] {
  return configuredEntries(accent).flatMap(({ look, theme, entry }) => {
    const { fg, accentFg } = LOOK_COLORS[look][theme];
    const bg = pageBackground(background, look, theme);
    return contrastWarnings("brand.accent", look, theme, [
      ["text on accent", entry.on ?? accentFg, entry.color],
      ["accent on page background", entry.color, bg],
      ["text on soft background", fg, softOf(entry, bg, theme)],
    ]);
  });
}

/** Call once, after the configuration is loaded. A low-contrast accent is still applied. */
export function applyBrandAccent(): void {
  const { accent, background } = getDeploymentConfig().brand;
  applyBrandStyle(
    "brand-accent",
    brandAccentCss(accent, background),
    brandAccentWarnings(accent, background),
  );
}
