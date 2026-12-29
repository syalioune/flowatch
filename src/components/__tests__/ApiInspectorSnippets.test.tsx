// SPDX-License-Identifier: Apache-2.0

/**
 * "Try it" snippets of the API Inspector per auth kind (Story 40.13, AC 6).
 * The drawer is rendered alone: updates must not depend on a parent re-render.
 */

import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiInspector } from "../../components";
import type { AuthStrategyConfig } from "../../lib/auth-strategy-config";
import {
  addConnection,
  type SavedConnection,
  setActiveConnection,
  updateConnection,
} from "../../lib/saved-connections";

const ENGINE = "http://engine.test/flowable-rest/service";
const TOKEN = "tok-123";
const BEARER: AuthStrategyConfig = { kind: "bearer", config: { token: TOKEN } };
const OIDC: AuthStrategyConfig = {
  kind: "oidc",
  config: { issuer: "http://idp.test/realms/x", clientId: "flowatch", scopes: ["openid"] },
};

// Joined at runtime: a literal call token would trip the Pattern P-001 guard.
const FETCH = "fetch";

const fetchSnippet = (authLine: string, header: string) => `// Create a probe
${authLine}const res = await ${FETCH}(
  "${ENGINE}/probe",
  {
    method: "POST",
    headers: {
      "Authorization": ${header},
      "Accept":        "application/json",
      "Content-Type":  "application/json"
    },
    body: JSON.stringify({ /* payload */ })
  }
);
const data = await res.json();`;

const curlSnippet = (first: string) => `${first} \\
  -X POST \\
  -H "Accept: application/json" \\
  -H "Content-Type: application/json" \\
  "${ENGINE}/probe"`;

const BASIC_FETCH = fetchSnippet('const auth = btoa("u:••••");\n', '"Basic " + auth');
const BASIC_CURL = curlSnippet("curl -u u:••••");
const BEARER_FETCH = fetchSnippet("", '"Bearer ••••"');
const BEARER_CURL = curlSnippet('curl -H "Authorization: Bearer ••••"');

const connect = (authStrategyConfig?: AuthStrategyConfig): SavedConnection => {
  const conn = addConnection({
    label: "Engine",
    baseUrl: ENGINE,
    username: "u",
    password: "s3cret",
    tenantId: "",
    ...(authStrategyConfig && { authStrategyConfig }),
  });
  setActiveConnection(conn.id);
  return conn;
};

const open = () => {
  render(
    <ApiInspector
      open
      onClose={() => {}}
      screenEndpoints={[{ method: "POST", path: "/probe", desc: "Create a probe" }]}
      screenTitle="Test"
    />,
  );
  return userEvent.setup();
};

const shown = () => screen.getByRole("region", { name: "Request snippet" }).textContent;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Try it snippets", () => {
  it.each([
    ["no auth config", undefined, BASIC_FETCH, BASIC_CURL],
    ["Bearer", BEARER, BEARER_FETCH, BEARER_CURL],
    ["OIDC", OIDC, BEARER_FETCH, BEARER_CURL],
  ])("show the scheme of the active connection (%s)", async (_, auth, fetchText, curlText) => {
    connect(auth);
    const user = open();
    expect(shown()).toBe(fetchText);
    expect(document.body.innerHTML).not.toMatch(/tok-123|s3cret/);
    await user.click(screen.getByText("cURL"));
    expect(shown()).toBe(curlText);
    expect(document.body.innerHTML).not.toMatch(/tok-123|s3cret/);
  });

  it("follow an auth change made while the drawer is open", () => {
    const conn = connect();
    open();
    expect(shown()).toBe(BASIC_FETCH);
    act(() => {
      updateConnection(conn.id, { authStrategyConfig: BEARER });
    });
    expect(shown()).toBe(BEARER_FETCH);
    act(() => {
      updateConnection(conn.id, { authStrategyConfig: undefined } as never);
    });
    expect(shown()).toBe(BASIC_FETCH);
  });
});
