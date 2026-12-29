// SPDX-License-Identifier: Apache-2.0

/** Story 40.14 AC 8 + 9 — restart / abort / connection rules of the list runner. */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../api";
import {
  isStaleListError,
  onRouterLoad,
  reloadAfter,
  runListLoader,
  useListLoading,
  useListSource,
} from "../list-loader";

const flush = () => new Promise((r) => setTimeout(r, 0));
const at = (searchStr = "", pathname = "/instances") => ({ pathname, searchStr });
const switchConnection = () => window.dispatchEvent(new CustomEvent("conn:config-changed"));
const currentSource = () => renderHook(() => useListSource()).result.current;

/** Each attempt stays open until the test settles it. */
function start(page?: number) {
  const attempts: {
    signal: AbortSignal;
    resolve: (rows: string) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const load = vi.fn(
    (signal: AbortSignal) =>
      new Promise<{ rows: string }>((resolve, reject) => {
        attempts.push({ signal, resolve: (rows) => resolve({ rows }), reject });
      }),
  );
  const result = runListLoader({
    path: "/instances",
    deps: { page },
    depsOf: (search) => {
      if (search.page === "bad") throw new Error("invalid search");
      return { page: search.page as number | undefined };
    },
    load,
  });
  result.catch(() => {});
  return { attempts, load, result };
}

beforeEach(() => api.setConfig({ tenantId: "" }));
afterEach(() => {
  onRouterLoad(at("", "/elsewhere")); // end what a failed test left running
  api.setConfig({ tenantId: "" });
});

describe("runListLoader", () => {
  it("returns the data with the connection it came from", async () => {
    const { attempts, result } = start();
    await flush();
    attempts[0]?.resolve("a");
    await expect(result).resolves.toEqual({ rows: "a", source: currentSource() });
  });

  it("reports the list as loading until the last query is answered", async () => {
    const { result: loading } = renderHook(() => useListLoading("/instances"));
    const { result: other } = renderHook(() => useListLoading("/tasks"));
    expect(loading.current).toBe(false);
    let run = {} as ReturnType<typeof start>;
    await act(async () => {
      run = start();
      await flush();
      onRouterLoad(at());
      await flush();
    });
    expect([loading.current, other.current]).toEqual([true, false]);
    await act(async () => {
      run.attempts[1]?.resolve("b");
      await run.result;
    });
    expect(loading.current).toBe(false);
  });

  it("a reload on the same URL cancels the query and returns the last one", async () => {
    const { attempts, result } = start(2);
    await flush();
    onRouterLoad(at("?page=2"));
    expect(attempts[0]?.signal.aborted).toBe(true);
    await flush();
    onRouterLoad(at("?page=2", "/instances/"));
    await flush();
    expect(attempts).toHaveLength(3);
    // Late answers of superseded queries are ignored.
    attempts[0]?.resolve("first");
    attempts[1]?.reject(new Error("second"));
    attempts[2]?.resolve("last");
    await expect(result).resolves.toMatchObject({ rows: "last" });
  });

  it("several reloads in a row start one query", async () => {
    const { attempts, load, result } = start();
    await flush();
    onRouterLoad(at());
    onRouterLoad(at());
    switchConnection();
    onRouterLoad(at());
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    attempts[1]?.resolve("b");
    await expect(result).resolves.toMatchObject({ rows: "b", source: currentSource() });
  });

  it.each([
    ["another page", at("", "/deployments")],
    ["a detail page", at("", "/instances/42")],
    ["another view of the list", at("?page=3")],
    ["an invalid search", at("?page=bad")],
  ])("going to %s aborts and does not restart", async (_, location) => {
    const { attempts, load, result } = start();
    await flush();
    onRouterLoad(location);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(attempts[0]?.signal.aborted).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("leaving still aborts after an overlap", async () => {
    const { attempts, result } = start();
    await flush();
    onRouterLoad(at());
    await flush();
    onRouterLoad(at("", "/deployments"));
    expect(attempts[1]?.signal.aborted).toBe(true);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rows and errors are not returned when the connection or tenant changed", async () => {
    const { attempts, result } = start();
    await flush();
    switchConnection();
    attempts[0]?.resolve("old connection");
    await flush();
    api.setConfig({ tenantId: "acme" });
    attempts[1]?.reject(new Error("old tenant"));
    await flush();
    attempts[2]?.resolve("new");
    await expect(result).resolves.toMatchObject({ rows: "new", source: currentSource() });
  });

  it("an error is stale once the connection changes; other errors never are", async () => {
    const { attempts, result } = start();
    const { result: source } = renderHook(() => useListSource());
    await flush();
    const error = new Error("HTTP 500");
    attempts[0]?.reject(error);
    await expect(result).rejects.toBe(error);
    expect(isStaleListError(error, source.current)).toBe(false);
    act(() => void switchConnection());
    expect(isStaleListError(error, source.current)).toBe(true);
    expect(isStaleListError(new Error("render"), source.current)).toBe(false);
    expect(isStaleListError("text", source.current)).toBe(false);
  });
});

describe("reloadAfter", () => {
  function deferred() {
    let resolve = (_: string) => {};
    const check = new Promise<string>((r) => {
      resolve = r;
    });
    return { check, resolve };
  }

  it("counts as loading during the check, then reloads with its result", async () => {
    const { result: loading } = renderHook(() => useListLoading("/instances"));
    const { check, resolve } = deferred();
    const reload = vi.fn();
    act(() => void reloadAfter("/instances", check, () => "/instances/", reload));
    expect(loading.current).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    await act(async () => {
      resolve("caps");
      await flush();
    });
    expect(reload).toHaveBeenCalledExactlyOnceWith("caps");
    expect(loading.current).toBe(false);
  });

  it("does nothing once the operator has left the list", async () => {
    const { check, resolve } = deferred();
    const reload = vi.fn();
    let pathname = "/instances";
    const done = reloadAfter("/instances", check, () => pathname, reload);
    pathname = "/instances/42";
    resolve("caps");
    await done;
    expect(reload).not.toHaveBeenCalled();
  });

  it("only the last of two waiting reloads runs, and none after a connection switch", async () => {
    const first = deferred();
    const last = deferred();
    const reload = vi.fn();
    const here = () => "/instances";
    const runs = [first, last].map((d) => reloadAfter("/instances", d.check, here, reload));
    first.resolve("first");
    last.resolve("last");
    await Promise.all(runs);
    expect(reload).toHaveBeenCalledExactlyOnceWith("last");

    const switched = deferred();
    const run = reloadAfter("/instances", switched.check, here, reload);
    switchConnection();
    switched.resolve("old engine");
    await run;
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
