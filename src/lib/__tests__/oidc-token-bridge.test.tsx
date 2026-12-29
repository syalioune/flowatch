// SPDX-License-Identifier: Apache-2.0

/**
 * OidcTokenBridge never hands out an expired token (Story 40.13).
 * `isAuthenticated` is only computed when a user is loaded, so it stays true
 * after a failed silent renew; `user.expired` is a live getter.
 */

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getOidcTokenAccessor } from "../oidc-accessor";
import { OidcTokenBridge } from "../oidc-provider";

const auth = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("react-oidc-context", () => ({
  AuthProvider: ({ children }: { children: unknown }) => children,
  useAuth: () => auth.current,
}));

const TOKEN = "tok-123";

afterEach(cleanup);

describe("OidcTokenBridge getToken", () => {
  it.each([
    ["valid", true, false, TOKEN],
    ["without an expiry", true, undefined, TOKEN],
    ["expired", true, true, null],
    ["not authenticated", false, false, null],
  ])("session %s", async (_, isAuthenticated, expired, expected) => {
    auth.current = { isAuthenticated, user: { access_token: TOKEN, expired } };
    render(<OidcTokenBridge />);
    expect(await getOidcTokenAccessor()?.getToken()).toBe(expected);
  });

  it("reads the expiry at call time, without a re-render", async () => {
    const user = { access_token: TOKEN, expired: false };
    auth.current = { isAuthenticated: true, user };
    render(<OidcTokenBridge />);
    user.expired = true;
    expect(await getOidcTokenAccessor()?.getToken()).toBeNull();
  });
});
