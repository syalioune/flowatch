// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  API_KEY_HEADER,
  apiKeyHeaders,
  DEFAULT_API_KEY_HEADER,
  resolveApiKeyHeaderName,
} from "../api-key-header";

describe("resolveApiKeyHeaderName", () => {
  it("defaults to X-APIKey for empty / invalid / Authorization values", () => {
    expect(DEFAULT_API_KEY_HEADER).toBe("X-APIKey");
    expect(resolveApiKeyHeaderName(undefined)).toBe("X-APIKey");
    expect(resolveApiKeyHeaderName("  ")).toBe("X-APIKey");
    expect(resolveApiKeyHeaderName("bad header")).toBe("X-APIKey");
    expect(resolveApiKeyHeaderName("Authorization")).toBe("X-APIKey");
  });

  it("accepts a valid token name (trimmed)", () => {
    expect(resolveApiKeyHeaderName(" X-Gateway-Key ")).toBe("X-Gateway-Key");
  });

  it("module default is X-APIKey when VITE_APIKEY_HEADER is unset", () => {
    expect(API_KEY_HEADER).toBe("X-APIKey");
  });
});

describe("apiKeyHeaders", () => {
  it("blank / undefined key → no header", () => {
    expect(apiKeyHeaders(undefined)).toEqual({});
    expect(apiKeyHeaders("   ")).toEqual({});
  });
  it("trims the key and uses the given header name", () => {
    expect(apiKeyHeaders(" k ")).toEqual({ "X-APIKey": "k" });
    expect(apiKeyHeaders("k", "apikey")).toEqual({ apikey: "k" });
  });
});
