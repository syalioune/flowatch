// SPDX-License-Identifier: Apache-2.0

/** Colour parsing and WCAG 2.1 contrast (Story 41.5, NFR-16). */

export type Srgb = { r: number; g: number; b: number };

const HEX = /^#(?:[0-9a-f]{3}){1,2}$/i;
const NUMBER = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
// CSS whitespace only: `\s` also matches a no-break space, which browsers reject.
const WS = "[ \\t\\r\\n\\f]";
const OKLCH = new RegExp(
  `^oklch\\(${WS}*${NUMBER}(%?)${WS}+${NUMBER}${WS}+(-?${NUMBER})(?:deg)?${WS}*\\)$`,
  "i",
);

/** Linear sRGB → gamma-encoded channel in [0, 255]; out-of-gamut values are clipped. */
function encode(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, encoded)) * 255);
}

/**
 * OKLCH → sRGB via OKLab and linear sRGB.
 * https://www.w3.org/TR/css-color-4/#color-conversion-code
 */
function oklchToSrgb(L: number, C: number, hDeg: number): Srgb {
  const hRad = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

/**
 * Parse `#rgb`, `#rrggbb` or an opaque `oklch(L C H)`; anything else is null.
 * The match is anchored and strict because an accepted string goes into a
 * stylesheet.
 */
export function parseColor(value: string): Srgb | null {
  if (HEX.test(value)) {
    const h = value.slice(1);
    const n = Number.parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const match = value.match(OKLCH);
  if (!match) return null;
  const [, lightness, percent, chroma, hue] = match;
  const L = Number(lightness) / (percent ? 100 : 1);
  const C = Number(chroma);
  const H = Number(hue);
  // An overlong number matches the pattern but overflows to Infinity.
  return L > 1 || !Number.isFinite(C) || !Number.isFinite(H) ? null : oklchToSrgb(L, C, H);
}

/** For values already validated or fixed in the source; throws on anything else. */
export function rgb(value: string): Srgb {
  const parsed = parseColor(value);
  if (!parsed) throw new Error("unsupported colour");
  return parsed;
}

/** `share` of `a` in `b`, mixed in sRGB. */
export function mix(a: Srgb, b: Srgb, share: number): Srgb {
  const channel = (k: keyof Srgb) => Math.round(share * a[k] + (1 - share) * b[k]);
  return { r: channel("r"), g: channel("g"), b: channel("b") };
}

export function toHex({ r, g, b }: Srgb): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** https://www.w3.org/TR/WCAG21/#dfn-relative-luminance */
function relativeLuminance({ r, g, b }: Srgb): number {
  const linearize = (c8: number): number => {
    const c = c8 / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: Srgb, b: Srgb): number {
  const lA = relativeLuminance(a);
  const lB = relativeLuminance(b);
  return (Math.max(lA, lB) + 0.05) / (Math.min(lA, lB) + 0.05);
}
