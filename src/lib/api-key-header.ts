// SPDX-License-Identifier: Apache-2.0

/**
 * Optional per-connection API-key header.
 *
 * NOT an auth strategy: the key travels IN ADDITION to whatever the active
 * AuthStrategy (Basic / Bearer / OIDC) puts in `Authorization`. Typical use is
 * an API gateway in front of flowable-rest that checks a key header while
 * Flowable itself still authenticates the user.
 *
 * The header name defaults to `X-APIKey` and is overridable at BUILD time via
 * the `VITE_APIKEY_HEADER` env var (Vite inlines `VITE_*` into the bundle).
 */

export const DEFAULT_API_KEY_HEADER = "X-APIKey";

// RFC 7230 header-name token.
const HEADER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * Normalise a configured header name. Empty / invalid / `Authorization` (owned
 * by the AuthStrategy) fall back to {@link DEFAULT_API_KEY_HEADER} so a typo
 * can't make every request throw or clobber the auth header.
 */
export function resolveApiKeyHeaderName(raw: string | undefined): string {
  const name = raw?.trim() ?? "";
  if (name === "" || !HEADER_TOKEN.test(name)) return DEFAULT_API_KEY_HEADER;
  if (name.toLowerCase() === "authorization") return DEFAULT_API_KEY_HEADER;
  return name;
}

export const API_KEY_HEADER: string = resolveApiKeyHeaderName(import.meta.env.VITE_APIKEY_HEADER);

/** Header map for a key: `{}` when the key is blank. */
export function apiKeyHeaders(
  key: string | undefined,
  headerName: string = API_KEY_HEADER,
): Record<string, string> {
  const k = key?.trim() ?? "";
  return k === "" ? {} : { [headerName]: k };
}
