// SPDX-License-Identifier: Apache-2.0

/** Story 41.2 (FR-66): the configured product name in titles and the sidebar. */

import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Logo } from "../../components";
import { documentTitle } from "../brand";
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

  it("is shown by Logo, with the full name as title", () => {
    render(<Logo />);
    expect(screen.getByText("Acme Workflow")).toHaveAttribute("title", "Acme Workflow");
  });
});
