// SPDX-License-Identifier: Apache-2.0

/** Story 41.4 (AC 8): the About tab keeps the Flowatch brand under any configured one. */

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsModal } from "../../components";
import { loadDeploymentConfig } from "../../lib/deployment-config";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("About tab with a company brand", () => {
  it("still shows the Flowatch name, version, licence and credits", async () => {
    const brand = { name: "Acme Workflow", showName: false, logo: { light: "a.svg" } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ brand }))),
    );
    await loadDeploymentConfig();
    vi.stubGlobal("__APP_VERSION__", "1.2.3");
    vi.stubGlobal("__BUILD_SHA__", "abc1234");
    vi.stubGlobal("__FLOWABLE_TESTED_VERSION__", "7.2.0");

    render(<SettingsModal open initialTab="about" onClose={() => {}} />);

    expect(await screen.findByRole("heading", { name: "Flowatch" })).toBeInTheDocument();
    expect(screen.getByText("version 1.2.3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Apache License 2.0" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Dependency credits" })).toBeInTheDocument();
    expect(screen.queryByText(/Acme/)).toBeNull();
  });
});
