// SPDX-License-Identifier: Apache-2.0

/** Story 41.2 (FR-66): the configured product name in titles and the sidebar. */

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { applyFavicon, documentTitle } from "../brand";
import { loadDeploymentConfig } from "../deployment-config";
import { useRouteMeta } from "../route-meta";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useRouterState: (opts: { select: (s: { matches: unknown[] }) => unknown }) =>
    opts.select({ matches: [] }),
}));

beforeAll(async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response('{"brand":{"name":"Acme Workflow"}}')),
  );
  await loadDeploymentConfig();
  vi.unstubAllGlobals();
});

afterEach(cleanup);

describe("configured product name", () => {
  it.each([
    ["Tasks", "Tasks · Acme Workflow"],
    ["", "Acme Workflow"],
    ["Acme Workflow", "Acme Workflow"],
  ])("documentTitle(%j) is %j", (screenTitle, expected) => {
    expect(documentTitle(screenTitle)).toBe(expected);
  });

  it("is the fallback route title", () => {
    expect(renderHook(() => useRouteMeta()).result.current.title).toBe("Acme Workflow");
  });
});

describe("applyFavicon (Story 41.4)", () => {
  /** jsdom does not load images. */
  const images: FakeImage[] = [];
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = "";
    constructor() {
      images.push(this);
    }
  }
  const icon = () => document.querySelector('link[rel="icon"]')?.getAttribute("href") ?? "";

  const configure = async (brand: object) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ brand }))),
    );
    await loadDeploymentConfig();
    images.length = 0;
    vi.stubGlobal("Image", FakeImage);
    document.head.innerHTML = '<link rel="icon" href="data:," />';
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sets the bundled icon when omitted, without loading anything", async () => {
    await configure({});
    applyFavicon();
    expect(images).toHaveLength(0);
    expect(icon()).not.toBe("data:,");
    expect(icon()).toMatch(/svg/);
  });

  it("sets the configured icon once it has loaded", async () => {
    await configure({ favicon: "acme.png" });
    applyFavicon();
    expect(images[0]?.src).toBe(`${window.location.origin}/brand/acme.png`);
    expect(icon()).toBe("data:,");
    images[0]?.onload?.();
    expect(icon()).toBe(`${window.location.origin}/brand/acme.png`);
  });

  it("warns once and sets the bundled icon when it cannot be loaded", async () => {
    await configure({ favicon: "s3cret.png" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    applyFavicon();
    images[0]?.onerror?.();
    expect(icon()).toMatch(/svg/);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(
      /^\[flowatch\] flowatch\.config\.json: brand\.favicon: /,
    );
    expect(warn.mock.calls[0]?.[0]).not.toContain("s3cret");
  });
});
