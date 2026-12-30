// SPDX-License-Identifier: Apache-2.0

/**
 * Deployment configuration (Story 41.2, FR-66, ADR-013).
 *
 * Deployers replace `/brand/flowatch.config.json` to adapt the published image
 * without rebuilding. It is loaded once, before the first render, and never
 * changes afterwards, so components read it with `getDeploymentConfig()`.
 *
 * The file format is a public contract: additive changes only within a major
 * version. `public/brand/flowatch.config.json` must equal the defaults below plus
 * `SHIPPED_BRAND_ASSETS` and the `brand.accent` entries copied from tokens.css, without
 * `brand.background`: derived surfaces would not equal the ones in tokens.css.
 */

import { parseColor } from "./contrast";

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

export type Look = (typeof LOOKS)[number];
export type Theme = (typeof THEMES)[number];

/** A company accent for one look × theme (Story 41.5). */
export interface AccentEntry {
  color: string;
  /** Text on the accent; `null` keeps the look's `--accent-fg`. */
  on: string | null;
  /** Tinted background; `null` derives it from the accent. */
  soft: string | null;
}

/** A page background for one look × theme (Story 41.7). */
export interface BackgroundEntry {
  color: string;
  /** Sidebar and insets; `null` derives it from `color`. */
  sunken: string | null;
}

export type PerLook<Entry> = Partial<Record<Look, Partial<Record<Theme, Entry>>>>;
export type AccentConfig = PerLook<AccentEntry>;
export type BackgroundConfig = PerLook<BackgroundEntry>;

export interface BrandConfig {
  name: string;
  showName: boolean;
  /** Resolved URLs; `null` means the bundled asset. */
  logo: { light: string | null; dark: string | null };
  favicon: string | null;
  /** A look × theme without an entry keeps the Flowatch accent. */
  accent: AccentConfig;
  /** A look × theme without an entry keeps the look's own surfaces. */
  background: BackgroundConfig;
}

export interface DeploymentConfig {
  brand: BrandConfig;
  defaults: DisplayDefaults;
}

export const DEFAULT_DEPLOYMENT_CONFIG: DeploymentConfig = {
  // An omitted asset is `null`, not the shipped path: a company mount replaces
  // all of /brand/, so a shipped path would answer 404 there.
  brand: {
    name: "Flowatch",
    showName: true,
    logo: { light: null, dark: null },
    favicon: null,
    accent: {},
    background: {},
  },
  defaults: { look: "editorial", theme: "light", density: "regular", showEndpoints: true },
};

/** Asset paths written in the shipped configuration file. */
export const SHIPPED_BRAND_ASSETS = {
  logo: { light: "flowatch-mark-light.svg", dark: "flowatch-mark-dark.svg" },
  favicon: "flowatch-favicon.svg",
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
export const LOG_PREFIX = "[flowatch] flowatch.config.json:";

let current = DEFAULT_DEPLOYMENT_CONFIG;

export const getDeploymentConfig = (): DeploymentConfig => current;

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Resolve an asset path against the configuration file's URL. Returns null unless
 * the result stays on the app's own origin AND protocol: the origin alone would
 * let `blob:` URLs through.
 */
export function resolveBrandAsset(path: string): string | null {
  try {
    const url = new URL(path, new URL(CONFIG_URL, window.location.origin));
    const { origin, protocol } = window.location;
    return url.origin === origin && url.protocol === protocol ? url.href : null;
  } catch {
    return null;
  }
}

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
    brand: {
      ...DEFAULT_DEPLOYMENT_CONFIG.brand,
      logo: { ...DEFAULT_DEPLOYMENT_CONFIG.brand.logo },
      accent: {},
      background: {},
    },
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

  let rejectedLogo = false;
  /** An omitted asset is silent; an unusable one is reported. */
  const asset = (field: string, value: unknown): string | null => {
    if (value === undefined) return null;
    const url = typeof value === "string" && value.trim() ? resolveBrandAsset(value.trim()) : null;
    if (url === null) {
      warnings.push(`${field}: expected a path on the app's own origin, using the default`);
    }
    return url;
  };

  const brand = section("brand", raw.brand, Object.keys(DEFAULT_DEPLOYMENT_CONFIG.brand));
  const name = brand?.name;
  if (typeof name === "string" && name.trim()) {
    config.brand.name = name.trim();
  } else if (name !== undefined) {
    warnings.push("brand.name: expected a non-empty string, using the default");
  }

  if (typeof brand?.showName === "boolean") {
    config.brand.showName = brand.showName;
  } else if (brand?.showName !== undefined) {
    warnings.push("brand.showName: expected true or false, using the default");
  }

  const logo = section("brand.logo", brand?.logo, ["light", "dark"]);
  // A misspelled key is a logo the operator meant to set: rejected too.
  const misspelled = Object.keys(logo ?? {}).some(
    (k) => !(THEMES as readonly string[]).includes(k),
  );
  if (misspelled || (brand?.logo !== undefined && !logo)) rejectedLogo = true;
  const themeLogo = (theme: (typeof THEMES)[number]) => {
    const url = asset(`brand.logo.${theme}`, logo?.[theme]);
    if (url === null && logo?.[theme] !== undefined) rejectedLogo = true;
    return url;
  };
  const light = themeLogo("light");
  const dark = themeLogo("dark");
  // One valid logo serves both themes.
  config.brand.logo = { light: light ?? dark, dark: dark ?? light };
  // A rejected logo behaves like one that cannot be loaded: the name replaces it.
  if (rejectedLogo && light === null && dark === null) config.brand.showName = true;

  config.brand.favicon = asset("brand.favicon", brand?.favicon);

  /** A colour string that is safe to put in a stylesheet, else null. */
  const color = (value: unknown): string | null =>
    typeof value === "string" && parseColor(value.trim()) ? value.trim() : null;
  /** `on` and `soft` are optional: an unusable one behaves like a missing one. */
  const optionalColor = (field: string, value: unknown): string | null => {
    const result = color(value);
    if (result === null && value !== undefined) {
      warnings.push(`${field}: expected a hex or oklch() colour, ignored`);
    }
    return result;
  };
  /** Without a usable `color` the whole entry is dropped. */
  const colorEntry = <K extends string>(path: string, value: unknown, optional: readonly K[]) => {
    const entry = section(path, value, ["color", ...optional]);
    if (!entry) return undefined;
    const main = color(entry.color);
    if (main === null) {
      warnings.push(`${path}.color: expected a hex or oklch() colour, ignoring the entry`);
      return undefined;
    }
    const rest = Object.fromEntries(
      optional.map((key) => [key, optionalColor(`${path}.${key}`, entry[key])]),
    ) as Record<K, string | null>;
    return { color: main, ...rest };
  };

  /** Keys are themes (all looks) and look names (one look). */
  const perLook = <K extends string>(field: string, value: unknown, optional: readonly K[]) => {
    const result: PerLook<{ color: string } & Record<K, string | null>> = {};
    const raw = section(field, value, [...THEMES, ...LOOKS]);
    const shared = {
      light: colorEntry(`${field}.light`, raw?.light, optional),
      dark: colorEntry(`${field}.dark`, raw?.dark, optional),
    };
    for (const look of LOOKS) {
      const own = section(`${field}.${look}`, raw?.[look], [...THEMES]);
      for (const theme of THEMES) {
        // Precedence is per entry: mixing fields would pair colours nobody paired.
        const entry = colorEntry(`${field}.${look}.${theme}`, own?.[theme], optional);
        const used = entry ?? shared[theme];
        if (used) result[look] = { ...result[look], [theme]: used };
      }
    }
    return result;
  };
  config.brand.accent = perLook("brand.accent", brand?.accent, ["on", "soft"]);
  config.brand.background = perLook("brand.background", brand?.background, ["sunken"]);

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
