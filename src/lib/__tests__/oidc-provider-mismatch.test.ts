// SPDX-License-Identifier: Apache-2.0

/**
 * A mounted OIDC provider serves only its own issuer and client (Story 40.13
 * review): another OIDC connection reloads, and gets no token until then.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reloadIfOidcProviderMismatch } from "../install-auth-strategy";
import {
  getActiveOidcTokenAccessor,
  markOidcProviderMounted,
  oidcProviderKey,
  resolveOidcProviderConfig,
  setOidcTokenAccessor,
} from "../oidc-accessor";
import { addConnection, setActiveConnection } from "../saved-connections";

let toasts: string[];
const onToast = (e: Event) => toasts.push((e as CustomEvent).detail.text);

const connect = (issuer: string, clientId = "flowatch") => {
  const conn = addConnection({
    label: `${issuer} ${clientId}`,
    baseUrl: "http://engine.test/flowable-rest/service",
    tenantId: "",
    authStrategyConfig: { kind: "oidc", config: { issuer, clientId, scopes: ["openid"] } },
  });
  setActiveConnection(conn.id);
};

beforeEach(() => {
  localStorage.clear();
  toasts = [];
  window.addEventListener("app:toast", onToast);
  setOidcTokenAccessor({
    getToken: async () => "tok-123",
    signIn: vi.fn(),
    signOut: vi.fn(),
    renewSilent: vi.fn(),
    isAuthenticated: true,
    username: "mira",
  });
  connect("http://idp.test/realms/a");
  const mounted = resolveOidcProviderConfig();
  if (!mounted) throw new Error("expected an OIDC config");
  markOidcProviderMounted(oidcProviderKey(mounted));
});

afterEach(() => {
  window.removeEventListener("app:toast", onToast);
  setOidcTokenAccessor(null);
  localStorage.clear();
  sessionStorage.clear();
});

describe("mounted OIDC provider", () => {
  it("serves its own connection without a reload", () => {
    reloadIfOidcProviderMismatch();
    expect(toasts).toEqual([]);
    expect(getActiveOidcTokenAccessor()).not.toBeNull();
  });

  it.each([
    ["issuer", "http://idp.test/realms/b", "flowatch"],
    ["client ID", "http://idp.test/realms/a", "other-client"],
  ])("reloads and withholds the token after a change of %s", (_, issuer, clientId) => {
    connect(issuer, clientId);
    expect(getActiveOidcTokenAccessor()).toBeNull();
    reloadIfOidcProviderMismatch();
    expect(toasts).toEqual([expect.stringMatching(/reloading/i)]);
  });
});
