// SPDX-License-Identifier: Apache-2.0

/**
 * API-key origin scoping (Story 40.11): the active connection's key is sent only
 * to the origin of that connection's saved `baseUrl`.
 *
 * Per Pattern P-009: mocks live at window.fetch — never on the api module.
 */

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_LOG, api } from "../../api";
import { ApiInspector } from "../../components";
import { apiKeyForUrl, installStrategyForActiveConnection } from "../install-auth-strategy";
import {
  addConnection,
  type SavedConnection,
  setActiveConnection,
  updateConnection,
} from "../saved-connections";

const ENGINE = "http://engine.test/flowable-rest/service";
const OTHER = "http://other.test/flowable-rest/service";
// gitguardian:ignore - test fixture, not a real secret
const KEY = "fixture-api-key";
// gitguardian:ignore - test fixture, not a real secret
const EDITED_KEY = "fixture-api-key-2";

let fetchMock: ReturnType<typeof vi.fn>;

const connect = (baseUrl = ENGINE): SavedConnection => {
  const conn = addConnection({
    label: "Engine",
    baseUrl,
    username: "u",
    password: "p",
    tenantId: "",
    apiKey: KEY,
  });
  setActiveConnection(conn.id);
  installStrategyForActiveConnection();
  return conn;
};

const sent = (call = 0) => {
  const [url, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  return { url, headers: init.headers as Record<string, string> };
};

beforeEach(() => {
  localStorage.clear();
  API_LOG.length = 0;
  fetchMock = vi.fn(
    async () =>
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  api.setApiKeyProvider(() => "");
  localStorage.clear();
});

describe("apiKeyForUrl", () => {
  it("returns the key for the connection origin only", () => {
    connect();
    expect(apiKeyForUrl("http://engine.test/dmn-api/x")).toBe(KEY);
    expect(apiKeyForUrl("http://other.test/flowable-rest/service")).toBe("");
    expect(apiKeyForUrl("https://engine.test/x")).toBe("");
    expect(apiKeyForUrl("http://engine.test:8081/x")).toBe("");
  });

  it("returns no key for an unparseable URL or without an active connection", () => {
    expect(apiKeyForUrl(ENGINE)).toBe("");
    connect();
    expect(apiKeyForUrl("http://[bad")).toBe("");
  });

  it("resolves a relative base URL against the page origin", () => {
    connect("/flowable-rest/service");
    expect(apiKeyForUrl("/flowable-rest/dmn-api/x")).toBe(KEY);
    expect(apiKeyForUrl(`${window.location.origin}/x`)).toBe(KEY);
    expect(apiKeyForUrl(OTHER)).toBe("");
  });

  it("does not match two opaque origins", () => {
    connect("localhost:8080/flowable-rest/service");
    expect(apiKeyForUrl("data:text/plain,x")).toBe("");
  });
});

describe("request funnel", () => {
  it("sends the key with a same-origin base override", async () => {
    connect();
    await api.runRaw("GET", "/dmn-repository/decisions");
    expect(sent().url).toBe("http://engine.test/flowable-rest/dmn-api/dmn-repository/decisions");
    expect(sent().headers["X-APIKey"]).toBe(KEY);
  });

  it("withholds the key from another origin but still sends the request", async () => {
    connect();
    api.setConfig({ baseUrl: OTHER });
    await api.runRaw("GET", "/dmn-repository/decisions");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent().headers).not.toHaveProperty("X-APIKey");
    expect(sent().headers.Authorization).toMatch(/^Basic /);
    expect(API_LOG[0]?.headers).not.toHaveProperty("X-APIKey");
  });

  it("sends the key on a same-origin multipart upload", async () => {
    connect();
    await api.deployDmn("d.dmn", "<definitions/>");
    expect(sent().headers["X-APIKey"]).toBe(KEY);
  });

  it("withholds the key from a multipart upload to another origin", async () => {
    connect();
    api.setConfig({ baseUrl: OTHER });
    await api.deployDmn("d.dmn", "<definitions/>");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent().headers).not.toHaveProperty("X-APIKey");
    expect(sent().headers.Authorization).toMatch(/^Basic /);
    expect(API_LOG[0]?.headers).not.toHaveProperty("X-APIKey");
  });

  it("withholds the key when a Try-it path changes the host", async () => {
    connect("http://engine");
    await api.runRaw("GET", ".other.test/x");
    expect(new URL(sent().url).host).toBe("engine.other.test");
    expect(sent().headers).not.toHaveProperty("X-APIKey");
  });

  it("applies an edited URL and key at once, never the new key on the old origin", async () => {
    const conn = connect();
    updateConnection(conn.id, { baseUrl: OTHER, apiKey: EDITED_KEY });
    await api.runRaw("GET", "/probe");
    expect(sent().url).toBe(`${OTHER}/probe`);
    expect(sent().headers["X-APIKey"]).toBe(EDITED_KEY);
  });

  it("still sends the tested key when pinging another origin", async () => {
    connect();
    await api.pingForConn({ baseUrl: OTHER, username: "u", password: "p", apiKey: EDITED_KEY });
    expect(sent().url).toBe(`${OTHER}/management/engine`);
    expect(sent().headers["X-APIKey"]).toBe(EDITED_KEY);
  });
});

describe("Inspector Copy as curl", () => {
  const copyFirstCall = async () => {
    const user = userEvent.setup();
    render(<ApiInspector open onClose={() => {}} screenEndpoints={[]} screenTitle="Test" />);
    await user.click(screen.getByText("Recent calls"));
    await user.click(screen.getByText("/probe").closest("button") as HTMLButtonElement);
    await user.click(screen.getByTestId("copy-as-curl"));
    return navigator.clipboard.readText();
  };

  it("re-injects the key for an entry from the connection origin", async () => {
    connect();
    await api.runRaw("GET", "/probe");
    expect(await copyFirstCall()).toContain(`X-APIKey: ${KEY}`);
  });

  it("does not give the key to an entry from another origin", async () => {
    connect();
    // A Test ping carries the tested connection's key, so the entry has the header.
    await api.pingForConn({ baseUrl: OTHER, apiKey: EDITED_KEY });
    // Without this the assertion below would pass with no gate at all.
    expect(API_LOG[0]?.headers).toHaveProperty("X-APIKey");
    API_LOG[0] = { ...(API_LOG[0] as (typeof API_LOG)[number]), path: "/probe" };
    const cmd = await copyFirstCall();
    expect(cmd).toContain("other.test");
    expect(cmd).not.toContain("X-APIKey");
  });

  it("emits the URL whose origin was checked when a Try-it path holds a backslash", async () => {
    connect("http://engine.test");
    // curl reads the raw `http://engine.test\\@other.test/x` as a call to other.test.
    await api.runRaw("GET", "\\@other.test/x");
    API_LOG[0] = { ...(API_LOG[0] as (typeof API_LOG)[number]), path: "/probe" };
    const cmd = await copyFirstCall();
    expect(cmd).toContain("'http://engine.test/@other.test/x'");
    expect(cmd).toContain(`X-APIKey: ${KEY}`);
  });
});
