// SPDX-License-Identifier: Apache-2.0

/**
 * Copy as curl on Bearer / OIDC connections (Story 40.13): which credentials the
 * copied command carries, resolved at the moment of the click.
 *
 * Per Pattern P-009: mocks live at window.fetch — never on the api module.
 */

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_LOG, type ApiLogEntry, api } from "../../api";
import { ApiInspector } from "../../components";
import { BearerAuthStrategy } from "../auth-strategy";
import type { AuthStrategyConfig } from "../auth-strategy-config";
import { installStrategyForActiveConnection } from "../install-auth-strategy";
import { setOidcTokenAccessor } from "../oidc-accessor";
import {
  addConnection,
  type SavedConnection,
  setActiveConnection,
  updateConnection,
} from "../saved-connections";

const ENGINE = "http://engine.test/flowable-rest/service";
const OTHER = "http://other.test/flowable-rest/service";
const TOKEN = "tok-123";
const NEW_TOKEN = "tok-abc";
// gitguardian:ignore - test fixture, not a real secret
const KEY = "fixture-api-key";

const PLACEHOLDER = "-H 'Authorization: Bearer <access-token>'";
const NO_CREDENTIALS = "Copied curl command without credentials";

const bearer = (token: string): AuthStrategyConfig => ({ kind: "bearer", config: { token } });
const OIDC: AuthStrategyConfig = {
  kind: "oidc",
  config: { issuer: "http://idp.test/realms/x", clientId: "flowatch", scopes: ["openid"] },
};

let fetchMock: ReturnType<typeof vi.fn>;
let toasts: { kind?: string; text: string; sub?: string; ttl?: number }[];
const onToast = (e: Event) => toasts.push((e as CustomEvent).detail);
const renewSilent = vi.fn();

const connect = (
  authStrategyConfig?: AuthStrategyConfig,
  extra: Partial<SavedConnection> = {},
): SavedConnection => {
  const conn = addConnection({
    label: "Engine",
    baseUrl: ENGINE,
    username: "u",
    password: "p",
    tenantId: "",
    ...(authStrategyConfig && { authStrategyConfig }),
    ...extra,
  });
  setActiveConnection(conn.id);
  installStrategyForActiveConnection();
  return conn;
};

const signIn = (getToken: () => Promise<string | null>) =>
  setOidcTokenAccessor({
    getToken,
    signIn: vi.fn(),
    signOut: vi.fn(),
    renewSilent,
    isAuthenticated: true,
    username: "mira",
  });

/** Patch the newest log entry; `/probe` is the row the helpers below open. */
const patchEntry = (patch: Partial<ApiLogEntry>) => {
  API_LOG[0] = { ...(API_LOG[0] as ApiLogEntry), path: "/probe", ...patch };
};

const openFirstCall = async () => {
  const user = userEvent.setup();
  render(<ApiInspector open onClose={() => {}} screenEndpoints={[]} screenTitle="Test" />);
  await user.click(screen.getByText("Recent calls"));
  await user.click(screen.getByText("/probe").closest("button") as HTMLButtonElement);
  return async () => {
    await user.click(screen.getByTestId("copy-as-curl"));
    await waitFor(() => expect(toasts).toHaveLength(1));
    return navigator.clipboard.readText();
  };
};

const copyFirstCall = async () => (await openFirstCall())();

const expectOkToast = () =>
  expect(toasts).toEqual([{ kind: "ok", text: "Copied curl command", ttl: 3000 }]);
const expectWarnToast = (reason: RegExp) =>
  expect(toasts).toEqual([
    { kind: "warn", text: NO_CREDENTIALS, sub: expect.stringMatching(reason), ttl: 5000 },
  ]);

beforeEach(() => {
  localStorage.clear();
  API_LOG.length = 0;
  toasts = [];
  renewSilent.mockClear();
  window.addEventListener("app:toast", onToast);
  fetchMock = vi.fn(
    async () =>
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.removeEventListener("app:toast", onToast);
  vi.unstubAllGlobals();
  setOidcTokenAccessor(null);
  localStorage.clear();
  installStrategyForActiveConnection();
});

describe("Basic connection", () => {
  it("copies the same command as before", async () => {
    connect();
    await api.runRaw("GET", "/probe");
    expect(await copyFirstCall()).toBe(
      [
        "curl -u 'u:p' \\",
        "  -X GET \\",
        "  -H 'Accept: application/json' \\",
        `  '${ENGINE}/probe'`,
      ].join("\n"),
    );
    expectOkToast();
  });
});

describe("Bearer connection", () => {
  it("copies the real token, no -u, and leaves the log redacted", async () => {
    connect(bearer(TOKEN));
    await api.runRaw("GET", "/probe");
    expect(await copyFirstCall()).toBe(
      [
        `curl -H 'Authorization: Bearer ${TOKEN}' \\`,
        "  -X GET \\",
        "  -H 'Accept: application/json' \\",
        `  '${ENGINE}/probe'`,
      ].join("\n"),
    );
    expectOkToast();
    expect(API_LOG[0]?.headers?.Authorization).toBe("Bearer ***");
    expect(document.body.textContent).toContain("Bearer ***");
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it("copies the token valid at the click, not at render time", async () => {
    const conn = connect(bearer(TOKEN));
    await api.runRaw("GET", "/probe");
    const copy = await openFirstCall();
    updateConnection(conn.id, { authStrategyConfig: bearer(NEW_TOKEN) });
    const cmd = await copy();
    expect(cmd).toContain(`Bearer ${NEW_TOKEN}`);
    expect(cmd).not.toContain(TOKEN);
  });

  it("copies the token for an entry logged without an Authorization header", async () => {
    connect(bearer(TOKEN));
    await api.runRaw("GET", "/probe");
    patchEntry({ headers: { Accept: "application/json" } });
    expect(await copyFirstCall()).toContain(`Bearer ${TOKEN}`);
    expectOkToast();
  });

  it("copies the placeholder when the strategy has no token", async () => {
    connect(bearer(TOKEN));
    await api.runRaw("GET", "/probe");
    // `loadConnections` drops a stored blank token (the connection then counts as
    // Basic), so the empty case is only reachable at the strategy level.
    vi.spyOn(BearerAuthStrategy.prototype, "authorizationHeader").mockResolvedValue(null);
    const cmd = await copyFirstCall();
    expect(cmd).toContain(`curl ${PLACEHOLDER}`);
    expect(cmd).not.toMatch(/-u |undefined|null|\*\*\*/);
    expectWarnToast(/no bearer token/i);
  });

  it("does not give the token to an entry from another origin", async () => {
    connect(bearer(TOKEN));
    await api.runRaw("GET", "/probe");
    patchEntry({ url: `${OTHER}/probe` });
    const cmd = await copyFirstCall();
    expect(cmd).toContain(`curl ${PLACEHOLDER}`);
    expect(cmd).toContain("other.test");
    expect(cmd).not.toContain(TOKEN);
    expectWarnToast(/another host/i);
  });

  it.each([
    ["the same origin", ENGINE],
    ["another origin", OTHER],
  ])("copies a Basic placeholder for a connection test on %s", async (_, baseUrl) => {
    connect(bearer(TOKEN));
    await api.pingForConn({ baseUrl, username: "u", password: "p" });
    expect(API_LOG[0]?.headers?.Authorization).toBe("Basic ***");
    patchEntry({});
    const cmd = await copyFirstCall();
    expect(cmd).toContain("curl -u '<username>:<password>'");
    expect(cmd).not.toContain("Authorization");
    expect(cmd).not.toContain(TOKEN);
    expectWarnToast(/connection test or another connection/i);
  });

  it("carries both the token and the API key", async () => {
    connect(bearer(TOKEN), { apiKey: KEY });
    await api.runRaw("GET", "/probe");
    const cmd = await copyFirstCall();
    expect(cmd).toContain(`-H 'Authorization: Bearer ${TOKEN}'`);
    expect(cmd).toContain(`-H 'X-APIKey: ${KEY}'`);
  });

  it("leaves the API key out when there is no token", async () => {
    connect(bearer(TOKEN), { apiKey: KEY });
    await api.runRaw("GET", "/probe");
    vi.spyOn(BearerAuthStrategy.prototype, "authorizationHeader").mockResolvedValue(null);
    const cmd = await copyFirstCall();
    expect(cmd).toContain(PLACEHOLDER);
    expect(cmd).not.toContain(KEY);
  });

  it("leaves the API key out of a connection-test copy", async () => {
    connect(bearer(TOKEN), { apiKey: KEY });
    await api.pingForConn({ baseUrl: ENGINE, username: "u", password: "p", apiKey: KEY });
    patchEntry({});
    const cmd = await copyFirstCall();
    expect(cmd).toContain("curl -u '<username>:<password>'");
    expect(cmd).not.toContain(KEY);
  });

  it("copies the token while a connection test is pending", async () => {
    connect(bearer(TOKEN));
    await api.runRaw("GET", "/probe");
    let finishPing = (_: Response) => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishPing = resolve;
        }),
    );
    const ping = api.pingForConn({ baseUrl: OTHER, username: "u", password: "p" });
    try {
      expect(api.getAuthStrategy().kind).toBe("basic");
      expect(await copyFirstCall()).toContain(`Bearer ${TOKEN}`);
    } finally {
      finishPing(new Response("{}", { headers: { "content-type": "application/json" } }));
      await ping;
    }
  });
});

describe("OIDC connection", () => {
  it("copies the token valid at the click, not at render time", async () => {
    connect(OIDC);
    signIn(async () => TOKEN);
    await api.runRaw("GET", "/probe");
    const copy = await openFirstCall();
    signIn(async () => NEW_TOKEN);
    const cmd = await copy();
    expect(cmd).toContain(`curl -H 'Authorization: Bearer ${NEW_TOKEN}'`);
    expect(cmd).not.toMatch(/-u /);
    expectOkToast();
  });

  it.each([
    ["the session has expired", () => signIn(async () => null)],
    ["the provider is not mounted", () => setOidcTokenAccessor(null)],
  ])("copies the placeholder when %s, without a silent renew", async (_, setUp) => {
    connect(OIDC);
    setUp();
    await api.runRaw("GET", "/probe");
    const cmd = await copyFirstCall();
    expect(cmd).toContain(`curl ${PLACEHOLDER}`);
    expect(cmd).not.toMatch(/-u |undefined|null|\*\*\*/);
    expectWarnToast(/not signed in/i);
    expect(renewSilent).not.toHaveBeenCalled();
  });

  it("does not give the token to an entry from another origin", async () => {
    connect(OIDC);
    signIn(async () => TOKEN);
    await api.runRaw("GET", "/probe");
    patchEntry({ url: `${OTHER}/probe` });
    const cmd = await copyFirstCall();
    expect(cmd).toContain(PLACEHOLDER);
    expect(cmd).not.toContain(TOKEN);
  });

  it("reports a failed token read and re-enables the button", async () => {
    connect(OIDC);
    signIn(async () => TOKEN);
    await api.runRaw("GET", "/probe");
    signIn(async () => {
      throw new Error("token store broken");
    });
    const copy = await openFirstCall();
    const writeSpy = vi.spyOn(navigator.clipboard, "writeText");
    await copy();
    expect(writeSpy).not.toHaveBeenCalled();
    expect(toasts).toEqual([
      { kind: "bad", text: "Copy failed", sub: "token store broken", ttl: 5000 },
    ]);
    await waitFor(() => expect(screen.getByTestId("copy-as-curl")).toBeEnabled());
  });
});
