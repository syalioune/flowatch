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

export const LOOKS = ["editorial", "terminal", "industrial"] as const;
export const THEMES = ["light", "dark"] as const;
export const DENSITIES = ["compact", "regular", "comfy"] as const;

/** Display settings a user starts with until they change them (Story 41.3). */
export interface DisplayDefaults {
  look: (typeof LOOKS)[number];
  theme: (typeof THEMES)[number];
  density: (typeof DENSITIES)[number];
  showEndpoints: boolean;
}

export interface DeploymentConfig {
  brand: { name: string };
  defaults: DisplayDefaults;
}

export const DEFAULT_DEPLOYMENT_CONFIG: DeploymentConfig = {
  brand: { name: "Flowatch" },
  defaults: { look: "editorial", theme: "light", density: "regular", showEndpoints: true },
};

/** Validity of each `defaults` field, shared with the stored user choices. */
export const DISPLAY_FIELDS: Record<keyof DisplayDefaults, (v: unknown) => boolean> = {
  look: (v) => (LOOKS as readonly unknown[]).includes(v),
  theme: (v) => (THEMES as readonly unknown[]).includes(v),
  density: (v) => (DENSITIES as readonly unknown[]).includes(v),
  showEndpoints: (v) => typeof v === "boolean",
};

const CONFIG_URL = "/brand/flowatch.config.json";
const TIMEOUT_MS = 1000;
const LOG_PREFIX = "[flowatch] flowatch.config.json:";

let current = DEFAULT_DEPLOYMENT_CONFIG;

export const getDeploymentConfig = (): DeploymentConfig => current;

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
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
  const config: DeploymentConfig = {
    brand: { ...DEFAULT_DEPLOYMENT_CONFIG.brand },
    defaults: { ...DEFAULT_DEPLOYMENT_CONFIG.defaults },
  };
  const reportUnknown = (obj: Record<string, unknown>, known: string[], prefix: string) => {
    for (const key of Object.keys(obj)) {
      if (!known.includes(key)) warnings.push(`${prefix}${key}: unknown field, ignored`);
    }
  };
  /** An omitted section is silent; anything but an object is reported. */
  const section = (name: string, value: unknown, known: string[]) => {
    if (value === undefined) return undefined;
    if (!isPlainObject(value)) {
      warnings.push(`${name}: expected an object, using the defaults`);
      return undefined;
    }
    reportUnknown(value, known, `${name}.`);
    return value;
  };

  if (!isPlainObject(raw)) {
    warnings.push("root: expected an object, using the defaults");
    return { config, warnings };
  }
  reportUnknown(raw, Object.keys(DEFAULT_DEPLOYMENT_CONFIG), "");

  const name = section("brand", raw.brand, ["name"])?.name;
  if (typeof name === "string" && name.trim()) {
    config.brand.name = name.trim();
  } else if (name !== undefined) {
    warnings.push("brand.name: expected a non-empty string, using the default");
  }

  const defaults = section("defaults", raw.defaults, Object.keys(DISPLAY_FIELDS));
  for (const [key, isValid] of Object.entries(DISPLAY_FIELDS)) {
    const value = defaults?.[key];
    if (value === undefined) continue;
    if (isValid(value)) Object.assign(config.defaults, { [key]: value });
    else warnings.push(`defaults.${key}: invalid value, using the default`);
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
