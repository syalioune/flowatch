// SPDX-License-Identifier: Apache-2.0
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_TWEAKS,
  readTweakChoices,
  resetTweakChoices,
  TWEAKS_STORAGE_KEY,
  TWEAKS_V1_STORAGE_KEY,
  type TweakValues,
} from "../lib/tweaks-storage";
import { useTweaks } from "../tweaks-panel";

const DARK_DEPLOYMENT: TweakValues = { ...BUILT_IN_TWEAKS, theme: "dark" };
const stored = () => JSON.parse(localStorage.getItem(TWEAKS_STORAGE_KEY) ?? "null") as unknown;
const mount = (defaults: TweakValues = BUILT_IN_TWEAKS) => renderHook(() => useTweaks(defaults));

beforeEach(() => {
  // A successful write also drops what an earlier test could not save.
  resetTweakChoices();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("useTweaks storage (Story 41.3)", () => {
  it("uses the v2 and v1 keys", () => {
    expect(TWEAKS_STORAGE_KEY).toBe("flowatch.tweaks.v2");
    expect(TWEAKS_V1_STORAGE_KEY).toBe("flowatch.tweaks.v1");
  });

  it("uses the deployment defaults without saving anything", () => {
    const { result } = mount(DARK_DEPLOYMENT);
    expect(result.current[0]).toEqual(DARK_DEPLOYMENT);
    expect(stored()).toBeNull();
  });

  it("stores only the changed keys, with both call forms", () => {
    const { result } = mount();
    act(() => result.current[1]("density", "compact"));
    expect(stored()).toEqual({ density: "compact" });
    act(() => result.current[1]({ look: "terminal", showEndpoints: false }));
    expect(stored()).toEqual({ density: "compact", look: "terminal", showEndpoints: false });
  });

  it("keeps a choice equal to the current default", () => {
    const { result } = mount();
    act(() => result.current[1]("theme", "light"));
    expect(mount(DARK_DEPLOYMENT).result.current[0].theme).toBe("light");
  });

  it("lets a new deployment default reach an untouched setting", () => {
    const first = mount();
    act(() => first.result.current[1]("density", "compact"));
    const [values] = mount(DARK_DEPLOYMENT).result.current;
    expect(values).toEqual({ ...DARK_DEPLOYMENT, density: "compact" });
  });

  it("drops invalid and unknown stored values", () => {
    localStorage.setItem(
      TWEAKS_STORAGE_KEY,
      JSON.stringify({
        look: "neon",
        theme: 1,
        density: "compact",
        accent: "toString",
        showEndpoints: "false",
        motion: "reduced",
      }),
    );
    expect(mount(DARK_DEPLOYMENT).result.current[0]).toEqual({
      ...DARK_DEPLOYMENT,
      density: "compact",
    });
  });

  it.each(["{not-json", '"garbage"', "null", "[1]"])("ignores a stored %s", (raw) => {
    localStorage.setItem(TWEAKS_STORAGE_KEY, raw);
    expect(mount().result.current[0]).toEqual(BUILT_IN_TWEAKS);
  });

  it("does not write back what another tab changed meanwhile", () => {
    const stale = mount();
    const other = mount();
    act(() => other.result.current[1]("showEndpoints", false));
    act(() => stale.result.current[1]("density", "comfy"));
    expect(stored()).toEqual({ showEndpoints: false, density: "comfy" });
    expect(stale.result.current[0].showEndpoints).toBe(false);
  });

  it("does not bring back choices another tab has reset", () => {
    const stale = mount();
    act(() => stale.result.current[1]("look", "terminal"));
    const other = mount();
    act(() => other.result.current[2]());
    act(() => stale.result.current[1]("density", "comfy"));
    expect(stored()).toEqual({ density: "comfy" });
    expect(stale.result.current[0].look).toBe("editorial");
  });

  it("keeps changes in memory when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const { result } = mount(DARK_DEPLOYMENT);
    act(() => result.current[1]("look", "terminal"));
    act(() => result.current[1]("density", "compact"));
    expect(result.current[0]).toMatchObject({
      look: "terminal",
      density: "compact",
      theme: "dark",
    });
    act(() => result.current[2]());
    expect(result.current[0]).toEqual(DARK_DEPLOYMENT);
  });

  const failWrites = () =>
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });

  it("saves an earlier failed change with the next successful one", () => {
    const { result } = mount();
    const writes = failWrites();
    act(() => result.current[1]("look", "terminal"));
    writes.mockRestore();
    act(() => result.current[1]("density", "compact"));
    expect(result.current[0]).toMatchObject({ look: "terminal", density: "compact" });
    expect(stored()).toEqual({ look: "terminal", density: "compact" });
  });

  it("does not bring back choices after a reset that could not be saved", () => {
    const { result } = mount();
    act(() => result.current[1]("look", "terminal"));
    const writes = failWrites();
    act(() => result.current[2]());
    writes.mockRestore();
    act(() => result.current[1]("density", "compact"));
    expect(result.current[0].look).toBe("editorial");
    expect(stored()).toEqual({ density: "compact" });
  });
});

describe("migration from flowatch.tweaks.v1 (Story 41.3)", () => {
  const V1 = JSON.stringify({
    look: "industrial",
    theme: "light",
    density: "regular",
    accent: "cobalt",
    showEndpoints: true,
  });

  it("keeps only the values that differ from the built-in ones, and leaves v1", () => {
    localStorage.setItem(TWEAKS_V1_STORAGE_KEY, V1);
    const { result } = mount(DARK_DEPLOYMENT);
    expect(stored()).toEqual({ look: "industrial", accent: "cobalt" });
    expect(result.current[0].theme).toBe("dark");
    expect(localStorage.getItem(TWEAKS_V1_STORAGE_KEY)).toBe(V1);
  });

  it.each(["{not-json", '{"theme":"light"}'])("writes an empty v2 for a v1 of %s", (raw) => {
    localStorage.setItem(TWEAKS_V1_STORAGE_KEY, raw);
    expect(readTweakChoices()).toEqual({});
    expect(stored()).toEqual({});
  });

  it("does not migrate again when v2 exists", () => {
    localStorage.setItem(TWEAKS_STORAGE_KEY, "{}");
    localStorage.setItem(TWEAKS_V1_STORAGE_KEY, V1);
    expect(readTweakChoices()).toEqual({});
  });

  it("does not migrate again after a reset", () => {
    localStorage.setItem(TWEAKS_V1_STORAGE_KEY, V1);
    const { result } = mount(DARK_DEPLOYMENT);
    act(() => result.current[2]());
    expect(result.current[0]).toEqual(DARK_DEPLOYMENT);
    expect(stored()).toEqual({});
    expect(mount(DARK_DEPLOYMENT).result.current[0]).toEqual(DARK_DEPLOYMENT);
    expect(localStorage.getItem(TWEAKS_V1_STORAGE_KEY)).toBe(V1);
  });
});
