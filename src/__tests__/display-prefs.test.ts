// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from "vitest";
import { applyDisplayPrefs } from "../lib/display-prefs";
import { BUILT_IN_TWEAKS } from "../lib/tweaks-storage";

const html = document.documentElement;
const accent = () => html.style.getPropertyValue("--accent");

beforeEach(() => {
  for (const name of [...html.getAttributeNames()]) html.removeAttribute(name);
});

describe("applyDisplayPrefs (Story 41.3)", () => {
  it("sets the four attributes and no accent by default", () => {
    applyDisplayPrefs(BUILT_IN_TWEAKS);
    expect(html.dataset).toMatchObject({
      look: "editorial",
      theme: "light",
      density: "regular",
      endpoints: "shown",
    });
    expect(accent()).toBe("");
  });

  it("sets the accent of the theme and removes it again", () => {
    applyDisplayPrefs({ ...BUILT_IN_TWEAKS, accent: "cobalt" });
    expect(accent()).toBe("oklch(52% 0.18 250)");
    applyDisplayPrefs({ ...BUILT_IN_TWEAKS, accent: "cobalt", theme: "dark" });
    expect(accent()).toBe("oklch(72% 0.18 250)");
    applyDisplayPrefs({ ...BUILT_IN_TWEAKS, showEndpoints: false });
    expect(accent()).toBe("");
    expect(html.dataset.endpoints).toBe("hidden");
  });
});
