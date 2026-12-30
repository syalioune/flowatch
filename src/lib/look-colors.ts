// SPDX-License-Identifier: Apache-2.0

import type { Look, Theme } from "./deployment-config";

type LookColor = "bg" | "fg" | "fgSoft" | "fgMute" | "accent" | "accentFg";

/**
 * Copies of tokens.css values, guarded by a test. Not read from the DOM: the brand
 * colours of all six look × theme combinations are checked at startup.
 */
export const LOOK_COLORS: Record<Look, Record<Theme, Record<LookColor, string>>> = {
  editorial: {
    light: {
      bg: "oklch(98.2% 0.005 80)",
      fg: "oklch(22% 0.01 60)",
      fgSoft: "oklch(45% 0.015 60)",
      fgMute: "oklch(52% 0.012 60)",
      accent: "oklch(52% 0.16 32)",
      accentFg: "#fff",
    },
    dark: {
      bg: "oklch(18% 0.005 80)",
      fg: "oklch(95% 0.005 80)",
      fgSoft: "oklch(75% 0.012 60)",
      fgMute: "oklch(64% 0.012 60)",
      accent: "oklch(72% 0.16 32)",
      accentFg: "oklch(18% 0.02 30)",
    },
  },
  terminal: {
    light: {
      bg: "oklch(98% 0 0)",
      fg: "oklch(20% 0 0)",
      fgSoft: "oklch(45% 0 0)",
      fgMute: "oklch(52% 0 0)",
      accent: "oklch(56% 0.21 264)",
      accentFg: "#fff",
    },
    dark: {
      bg: "oklch(13% 0.005 260)",
      fg: "oklch(96% 0.005 260)",
      fgSoft: "oklch(72% 0.015 260)",
      fgMute: "oklch(64% 0.012 260)",
      accent: "oklch(72% 0.18 264)",
      accentFg: "oklch(14% 0.02 260)",
    },
  },
  industrial: {
    light: {
      bg: "oklch(97% 0.008 240)",
      fg: "oklch(20% 0.02 250)",
      fgSoft: "oklch(44% 0.025 250)",
      fgMute: "oklch(52% 0.022 250)",
      accent: "oklch(52% 0.17 250)",
      accentFg: "#fff",
    },
    dark: {
      bg: "oklch(16% 0.012 250)",
      fg: "oklch(94% 0.01 250)",
      fgSoft: "oklch(72% 0.018 250)",
      fgMute: "oklch(64% 0.018 250)",
      accent: "oklch(70% 0.18 250)",
      accentFg: "oklch(15% 0.03 250)",
    },
  },
};
