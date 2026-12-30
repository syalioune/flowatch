// SPDX-License-Identifier: Apache-2.0

/**
 * Deployment configuration (Story 41.2, FR-66, ADR-013).
 *
 * Deployers replace `/brand/flowatch.config.json` to adapt the published image
 * without rebuilding. It is loaded once, before the first render, and never
 * changes afterwards, so components read it with `getDeploymentConfig()`.
 *
 * The file format is a public contract: additive changes only within a major
 * version. `public/brand/flowatch.config.json` must equal the defaults below.
 */

export interface DeploymentConfig {
  brand: { name: string };
}

export const DEFAULT_DEPLOYMENT_CONFIG: DeploymentConfig = { brand: { name: "Flowatch" } };

const CONFIG_URL = "/brand/flowatch.config.json";
const TIMEOUT_MS = 1000;
const LOG_PREFIX = "[flowatch] flowatch.config.json:";

let current = DEFAULT_DEPLOYMENT_CONFIG;

export const getDeploymentConfig = (): DeploymentConfig => current;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Validate the parsed file. Only known fields are copied; an omitted field uses
 * its default silently. Warnings name the field and never quote the value,
 * which could be a secret put there by mistake.
 */
export function parseDeploymentConfig(raw: unknown): {
  config: DeploymentConfig;
  warnings: string[];
} {
  const warnings: string[] = [];
  const config: DeploymentConfig = { brand: { ...DEFAULT_DEPLOYMENT_CONFIG.brand } };
  const reportUnknown = (obj: Record<string, unknown>, known: string, prefix: string) => {
    for (const key of Object.keys(obj)) {
      if (key !== known) warnings.push(`${prefix}${key}: unknown field, ignored`);
    }
  };

  if (!isPlainObject(raw)) {
    warnings.push("root: expected an object, using the defaults");
    return { config, warnings };
  }
  reportUnknown(raw, "brand", "");

  const { brand } = raw;
  if (brand === undefined) return { config, warnings };
  if (!isPlainObject(brand)) {
    warnings.push("brand: expected an object, using the defaults");
    return { config, warnings };
  }
  reportUnknown(brand, "name", "brand.");

  const { name } = brand;
  if (typeof name === "string" && name.trim()) {
    config.brand.name = name.trim();
  } else if (name !== undefined) {
    warnings.push("brand.name: expected a non-empty string, using the default");
  }
  return { config, warnings };
}

/**
 * Load the file, giving up after one second (headers and body). Never rejects:
 * on any failure the bundled defaults stay, with one warning (none on 404).
 *
 * This is the one `fetch` outside the request funnel: it is a same-origin static
 * file, not a Flowable call, so it does not belong in the API Inspector.
 */
export async function loadDeploymentConfig(): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const options: RequestInit = {
    cache: "no-cache",
    mode: "same-origin",
    signal: controller.signal,
  };
  let failure = "request failed";
  try {
    const res = await fetch(CONFIG_URL, options); // p-001-allow
    if (res.status === 404) return;
    failure = `HTTP ${res.status}`;
    if (!res.ok) throw new Error(failure);
    failure = "response could not be read";
    const text = await res.text();
    failure = "not valid JSON";
    const { config, warnings } = parseDeploymentConfig(JSON.parse(text));
    current = config;
    for (const warning of warnings) console.warn(`${LOG_PREFIX} ${warning}`);
  } catch {
    const reason = controller.signal.aborted ? "timed out" : failure;
    console.warn(`${LOG_PREFIX} not loaded (${reason}), using the defaults`);
  } finally {
    clearTimeout(timer);
  }
}
