// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { contrastRatio, parseColor, toHex } from "../contrast";

describe("parseColor", () => {
  it.each([
    ["#000", { r: 0, g: 0, b: 0 }],
    ["#FfF", { r: 255, g: 255, b: 255 }],
    ["#0052cc", { r: 0, g: 82, b: 204 }],
    ["oklch(0% 0 0)", { r: 0, g: 0, b: 0 }],
    ["oklch(100% 0 0)", { r: 255, g: 255, b: 255 }],
    ["oklch(1 0 0)", { r: 255, g: 255, b: 255 }],
    ["oklch(.0 0 0deg)", { r: 0, g: 0, b: 0 }],
    ["OKLCH( 100% 0 -90 )", { r: 255, g: 255, b: 255 }],
    ["oklch(\n\t100% 0 0\n)", { r: 255, g: 255, b: 255 }],
    // Published values of the sRGB primaries and of CSS `green`, not computed by this code.
    ["oklch(62.796% 0.25768 29.234)", { r: 255, g: 0, b: 0 }],
    ["oklch(86.644% 0.29483 142.495)", { r: 0, g: 255, b: 0 }],
    ["oklch(45.201% 0.31321 264.052)", { r: 0, g: 0, b: 255 }],
    ["oklch(51.975% 0.17686 142.495)", { r: 0, g: 128, b: 0 }],
  ])("reads %s", (value, rgb) => {
    expect(parseColor(value)).toEqual(rgb);
  });

  it("clips an out-of-gamut oklch() per channel", () => {
    const rgb = parseColor("oklch(70% 0.4 150)");
    expect(rgb).toMatchObject({ r: 0 });
    expect(Object.values(rgb ?? {}).every((c) => c >= 0 && c <= 255)).toBe(true);
  });

  it.each([
    "",
    "red",
    "#ffff",
    "#12345",
    "#ffffff80",
    "#ggg",
    "rgb(0 0 0)",
    `oklch(50% 0.1 ${"9".repeat(400)})`,
    "var(--bg)",
    "oklch(50% 0.1 20 / 0.5)",
    "oklch(50% 10% 20)",
    "oklch(50% none 20)",
    "oklch(80 0.1 20)",
    "oklch(101% 0.1 20)",
    "oklch(50%0.1 20)",
    "oklch(50%\u00a00.1\u00a020)",
    "oklch(50%\u202f0.1\u202f20)",
    "oklch(50%\v0.1\v20)",
    "#000;",
    "#000}",
    "oklch(50% 0.1 20); } body { display: none",
  ])("rejects %j", (value) => {
    expect(parseColor(value)).toBeNull();
  });
});

describe("contrastRatio and toHex", () => {
  it("is 21:1 for black on white, in either order", () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, black)).toBeCloseTo(21, 5);
  });

  it("writes a six-digit hex", () => {
    expect(toHex({ r: 0, g: 10, b: 255 })).toBe("#000aff");
  });
});
