// SPDX-License-Identifier: Apache-2.0

/**
 * useEngineCapabilities: conservative baseline until the engine version is
 * known, then the capabilities of the connected engine.
 */

import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../api";
import { capabilitiesFor, resetEngineCapabilitiesCache } from "../engine-capabilities";
import { useEngineCapabilities } from "../use-engine-capabilities";

beforeEach(() => {
  resetEngineCapabilitiesCache();
  api.setConfig({
    baseUrl: "http://localhost:8080/flowable-rest/service",
    username: "rest-admin",
    // gitguardian:ignore - test fixture, not a real secret
    password: "test",
    tenantId: "",
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useEngineCapabilities", () => {
  it("returns the baseline first, then the engine's capabilities", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ name: "Flowable", version: "7.2.0" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const { result } = renderHook(() => useEngineCapabilities());
    expect(result.current).toEqual(capabilitiesFor(null));
    await waitFor(() => expect(result.current.version).toBe("7.2.0"));
  });

  it("keeps the baseline when the engine cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    );
    const { result } = renderHook(() => useEngineCapabilities());
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current).toEqual(capabilitiesFor(null));
  });
});
