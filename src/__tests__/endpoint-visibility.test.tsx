// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EndpointCaption } from "../components/EndpointCaption";
import { applyEndpointVisibility } from "../lib/display-prefs";
import { TweakToggle } from "../tweaks-panel";

// Story 41.1 (FR-65). jsdom applies no stylesheet: visibility itself is proven in
// e2e/endpoint-chips.spec.ts.
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.endpoints;
});

describe("applyEndpointVisibility", () => {
  it.each([
    [true, "shown"],
    [false, "hidden"],
    [undefined, "shown"],
  ])("maps %s to data-endpoints=%s", (value, expected) => {
    applyEndpointVisibility(value);
    expect(document.documentElement.dataset.endpoints).toBe(expected);
  });
});

describe("Show endpoints switch", () => {
  it.each([true, false])("is a named switch announcing %s", (value) => {
    const onChange = vi.fn();
    render(<TweakToggle label="Show endpoints" value={value} onChange={onChange} />);
    const toggle = screen.getByRole("switch", { name: "Show endpoints" });
    expect(toggle.getAttribute("aria-checked")).toBe(String(value));
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(!value);
  });
});

describe("EndpointCaption", () => {
  it("renders its text inside the hideable inner span, keeping the outer spacer", () => {
    const { container } = render(<EndpointCaption>GET /x/{"abc"}</EndpointCaption>);
    const text = container.querySelector(".endpoint-caption > .endpoint-caption-text");
    expect(text?.textContent).toBe("GET /x/abc");
  });
});

describe("display.css", () => {
  const css = readFileSync(join(__dirname, "..", "styles", "display.css"), "utf-8");

  it("hides the chips, caption text, drawer block and other theme's logo, and only those", () => {
    const hiding = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /display:\s*none/.test(body ?? ""))
      .flatMap(([, selectors]) => (selectors ?? "").split(",").map((s) => s.trim()));
    expect(hiding).toEqual([
      'html[data-endpoints="hidden"] .page-head-endpoints',
      'html[data-endpoints="hidden"] .endpoint-caption-text',
      'html[data-endpoints="hidden"] .endpoint-block',
      'html[data-theme="dark"] .brand-logo-light',
      'html:not([data-theme="dark"]) .brand-logo-dark',
    ]);
  });
});
