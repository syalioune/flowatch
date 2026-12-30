// SPDX-License-Identifier: Apache-2.0

/**
 * Display preferences carried on `<html>` (Pattern P-007). Written once before
 * the first render (main.tsx, Story 41.3) and then on every change (app.tsx).
 */

import type { TweakValues } from "./tweaks-storage";

export const ACCENT_PALETTES: Record<string, { name: string; light?: string; dark?: string }> = {
  default: { name: "Default" },
  cobalt: { name: "Cobalt", light: "oklch(52% 0.18 250)", dark: "oklch(72% 0.18 250)" },
  emerald: { name: "Emerald", light: "oklch(54% 0.15 155)", dark: "oklch(72% 0.15 155)" },
  amber: { name: "Amber", light: "oklch(62% 0.16 60)", dark: "oklch(78% 0.16 60)" },
  magenta: { name: "Magenta", light: "oklch(54% 0.20 340)", dark: "oklch(72% 0.20 340)" },
};

/**
 * Story 41.1 (FR-65): hiding the endpoint references is a display choice, not an
 * access control: the calls still run and the API Inspector still lists them.
 */
export function applyEndpointVisibility(value: unknown): void {
  document.documentElement.dataset.endpoints = value === false ? "hidden" : "shown";
}

export function applyDisplayPrefs(values: TweakValues): void {
  const root = document.documentElement;
  root.dataset.look = values.look;
  root.dataset.theme = values.theme;
  root.dataset.density = values.density;
  applyEndpointVisibility(values.showEndpoints);
  const accent = ACCENT_PALETTES[values.accent]?.[values.theme];
  if (accent) {
    root.style.setProperty("--accent", accent);
    // Switches the brand stylesheet off (brand-accent.ts, Story 41.5).
    root.dataset.accent = values.accent;
  } else {
    root.style.removeProperty("--accent");
    delete root.dataset.accent;
  }
}
