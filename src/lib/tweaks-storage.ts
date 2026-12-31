// SPDX-License-Identifier: Apache-2.0

/**
 * Storage of the display choices a user made (Story 41.3, Pattern P-007).
 *
 * `flowatch.tweaks.v2` holds only the settings the user changed, so a later
 * change of the deployment's defaults still reaches the others. The effective
 * value is: user choice, else deployment default, else built-in value.
 */

import type { DisplayDefaults } from "./deployment-config";
import { DEFAULT_DEPLOYMENT_CONFIG, DISPLAY_FIELDS, isPlainObject } from "./deployment-config";
import { ACCENT_PALETTES } from "./display-prefs";

export interface TweakValues extends DisplayDefaults {
  accent: string;
}
export type TweakChoices = Partial<TweakValues>;

export const BUILT_IN_TWEAKS: TweakValues = {
  ...DEFAULT_DEPLOYMENT_CONFIG.defaults,
  accent: "default",
};

export const TWEAKS_STORAGE_KEY = "flowatch.tweaks.v2";
/** Read once to migrate; never written or deleted. */
export const TWEAKS_V1_STORAGE_KEY = "flowatch.tweaks.v1";

const FIELDS: Record<keyof TweakValues, (v: unknown) => boolean> = {
  ...DISPLAY_FIELDS,
  accent: (v) => typeof v === "string" && Object.hasOwn(ACCENT_PALETTES, v),
};

/** The known settings with a valid value; anything else is dropped. */
function parseChoices(raw: string): TweakChoices {
  const choices: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return choices;
    for (const [key, isValid] of Object.entries(FIELDS)) {
      if (isValid(parsed[key])) choices[key] = parsed[key];
    }
  } catch {
    /* unreadable: no choices */
  }
  return choices;
}

/** False when storage is unavailable (private mode, quota exceeded). */
function write(choices: TweakChoices): boolean {
  try {
    localStorage.setItem(TWEAKS_STORAGE_KEY, JSON.stringify(choices));
    return true;
  } catch {
    return false;
  }
}

/**
 * The stored choices. Without a v2 entry, a v1 entry is migrated: v1 saved every
 * setting, so only the values that differ from the built-in ones are choices.
 */
export function readTweakChoices(): TweakChoices {
  try {
    const stored = localStorage.getItem(TWEAKS_STORAGE_KEY);
    if (stored !== null) return parseChoices(stored);
    const v1 = localStorage.getItem(TWEAKS_V1_STORAGE_KEY);
    if (v1 === null) return {};
    const migrated: TweakChoices = Object.fromEntries(
      Object.entries(parseChoices(v1)).filter(
        ([key, value]) => value !== BUILT_IN_TWEAKS[key as keyof TweakValues],
      ),
    );
    write(migrated);
    return migrated;
  } catch {
    return {};
  }
}

/** What failed writes left out of storage; the next successful write includes it. */
let unsavedEdits: TweakChoices = {};
let unsavedReset = false;

function writePending(choices: TweakChoices): boolean {
  if (!write(choices)) return false;
  unsavedEdits = {};
  unsavedReset = false;
  return true;
}

/**
 * Add the edits to what is stored now, not to what this tab read at startup, so
 * a second tab cannot write stale choices back. `inMemory` is the fallback when
 * storage is unavailable.
 */
export function saveTweakChoices(edits: TweakChoices, inMemory: TweakChoices): TweakChoices {
  unsavedEdits = { ...unsavedEdits, ...edits };
  const merged = { ...(unsavedReset ? {} : readTweakChoices()), ...unsavedEdits };
  return writePending(merged) ? merged : { ...inMemory, ...edits };
}

/** Writes `{}` rather than removing the key, which would migrate v1 again. */
export function resetTweakChoices(): TweakChoices {
  unsavedEdits = {};
  unsavedReset = true;
  writePending({});
  return {};
}
