// SPDX-License-Identifier: Apache-2.0

/** Story 41.4 (FR-67): configured logos, name and version tag in the sidebar. */

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { loadDeploymentConfig, SHIPPED_BRAND_ASSETS } from "../../lib/deployment-config";
import { Logo } from "../BrandLogo";

let warn: MockInstance<typeof console.warn>;

async function show(brand: object) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ brand }))),
  );
  await loadDeploymentConfig();
  return render(<Logo />).container;
}

const images = (el: HTMLElement) => [...el.querySelectorAll("img")];
const names = (el: HTMLElement) => [...el.querySelectorAll(".brand-name")];
const tag = (el: HTMLElement) => el.querySelector(".brand-tag");
const url = (file: string) => `${window.location.origin}/brand/${file}`;

beforeEach(() => {
  vi.stubGlobal("__APP_VERSION__", "1.2.3-beta.4");
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Logo", () => {
  it("renders one decorative image per theme beside the name", async () => {
    const el = await show({ name: "Acme Workflow", logo: { light: "l.svg", dark: "d.svg" } });
    expect(images(el).map((i) => [i.getAttribute("src"), i.alt, i.className])).toEqual([
      [url("l.svg"), "", "brand-logo-light"],
      [url("d.svg"), "", "brand-logo-dark"],
    ]);
    expect(names(el)).toHaveLength(1);
    expect(names(el)[0]).toHaveTextContent("Acme Workflow");
    expect(names(el)[0]).toHaveAttribute("title", "Acme Workflow");
  });

  it("renders a single image when both themes share one logo", async () => {
    const el = await show({ logo: { light: "a.svg" } });
    expect(images(el)).toHaveLength(1);
    expect(images(el)[0]).not.toHaveAttribute("class");
  });

  it("names the logo after the product when the name is hidden", async () => {
    const el = await show({ name: "Acme", showName: false, logo: { light: "a.svg" } });
    expect(images(el)[0]).toHaveAttribute("alt", "Acme");
    expect(names(el)).toHaveLength(0);
  });

  it("falls back to the bundled mark of the theme when the name is shown", async () => {
    const el = await show({ logo: { light: "l.svg", dark: "d.svg" } });
    for (const img of images(el)) fireEvent.error(img);
    const [light, dark] = images(el).map((i) => i.getAttribute("src"));
    expect(light).not.toContain("/brand/");
    expect(dark).not.toContain("/brand/");
    expect(light).not.toBe(dark);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      expect.stringMatching(/^\[flowatch\] flowatch\.config\.json: brand\.logo\.light: /),
      expect.stringMatching(/^\[flowatch\] flowatch\.config\.json: brand\.logo\.dark: /),
    ]);
  });

  it("shows the name instead of a logo that cannot be loaded", async () => {
    const el = await show({ name: "Acme", showName: false, logo: { light: "a.svg" } });
    for (const img of images(el)) fireEvent.error(img);
    expect(images(el)).toHaveLength(0);
    expect(names(el)).toHaveLength(1);
    expect(names(el)[0]).toHaveTextContent("Acme");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("replaces only the theme whose logo failed", async () => {
    const el = await show({
      name: "Acme",
      showName: false,
      logo: { light: "l.svg", dark: "d.svg" },
    });
    const [light] = images(el);
    if (light) fireEvent.error(light);
    expect(images(el).map((i) => i.getAttribute("src"))).toEqual([url("d.svg")]);
    expect(el.querySelector(".brand-mark")).toHaveClass("brand-logo-dark");
    expect(names(el)[0]).toHaveClass("brand-logo-light");
  });

  it.each(["develop", "pr-12"])("shows the non-semver version %s without a v", async (version) => {
    vi.stubGlobal("__APP_VERSION__", version);
    const el = await show({});
    expect(tag(el)?.textContent).toBe(version);
    expect(tag(el)).toHaveAttribute("title", version);
  });

  it.each([
    ["no logo configured", {}],
    ["the shipped logos", SHIPPED_BRAND_ASSETS],
  ])("shows the version tag with %s", async (_label, brand) => {
    const el = await show(brand);
    expect(tag(el)).toHaveTextContent("v1.2.3-beta.4");
    expect(tag(el)).toHaveAttribute("title", "v1.2.3-beta.4");
  });

  it.each([
    ["another name", { name: "Acme" }],
    ["a hidden name", { showName: false }],
    ["another logo", { logo: { light: "a.svg" } }],
    ["another dark logo", { logo: { ...SHIPPED_BRAND_ASSETS.logo, dark: "a.svg" } }],
  ])("shows no tag with %s", async (_label, brand) => {
    expect(tag(await show(brand))).toBeNull();
  });
});
