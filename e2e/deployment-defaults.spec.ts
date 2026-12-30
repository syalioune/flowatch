// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — deployment defaults for the display settings (Story 41.3, FR-66).
 *
 * `page.route` only replaces Flowatch's own static configuration file, never the
 * engine.
 */

import { expect, type Page, test } from "@playwright/test";

const CONFIG = "**/brand/flowatch.config.json";
const V1 = "flowatch.tweaks.v1";
const V2 = "flowatch.tweaks.v2";
const CONNECTIONS = "flowatch.connections.v1";
const ATTRIBUTES = ["data-look", "data-theme", "data-density", "data-endpoints"] as const;

// The panel covers the Topbar buttons at 1280×720.
test.use({ viewport: { width: 1440, height: 900 } });

const serveDefaults = async (page: Page, defaults: Record<string, unknown>, delayMs = 0) => {
  await page.unroute(CONFIG);
  await page.route(CONFIG, async (route) => {
    await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ json: { defaults } }).catch(() => {});
  });
};

const html = (page: Page) => page.locator("html");
/** The app mounts after the configuration is loaded (Story 41.2). */
const mounted = (page: Page) => expect(page.locator(".brand")).toBeVisible();

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const choices = async (page: Page) => JSON.parse((await stored(page, V2)) ?? "null") as unknown;

const openTweaks = async (page: Page) => {
  await page.getByTestId("tweaks-toggle").click();
  await expect(page.getByTestId("tweaks-panel")).toBeVisible();
};

/** TweakRadio selects by pointer position: click the middle of the segment. */
const pickSegment = (page: Page, name: string) =>
  page.getByTestId("tweaks-panel").getByRole("radio", { name }).click();

test.describe("Deployment defaults (Story 41.3)", () => {
  test("the first render uses them, never the built-in ones", async ({ page }) => {
    // The observer misses attributes that `index.html` itself sets, and the App
    // effect would write the same values after mounting. So also record what is
    // set while the configuration is held, and when React mounts.
    await page.addInitScript((attributes) => {
      const snapshot = () => attributes.map((a) => document.documentElement.getAttribute(a));
      const w = window as unknown as { whileHeld: unknown; atMount: unknown };
      document.addEventListener("DOMContentLoaded", () => {
        const root = document.getElementById("root");
        if (!root) return;
        w.whileHeld = { attributes: snapshot(), mounted: root.hasChildNodes() };
        // Synchronous on purpose: an observer callback runs after the App effect.
        const insert = root.appendChild.bind(root);
        root.appendChild = (node) => {
          w.atMount ??= snapshot();
          return insert(node);
        };
      });
    }, ATTRIBUTES);
    await page.addInitScript((attributes) => {
      const seen: string[] = [];
      (window as unknown as { seenAttributes: string[] }).seenAttributes = seen;
      new MutationObserver((records) => {
        for (const r of records) {
          const value = (r.target as Element).getAttribute(r.attributeName ?? "");
          if (r.target === document.documentElement) seen.push(`${r.attributeName}=${value}`);
        }
      }).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: [...attributes],
      });
    }, ATTRIBUTES);
    await serveDefaults(
      page,
      { look: "terminal", theme: "dark", density: "compact", showEndpoints: false },
      500,
    );
    await page.goto("/tasks");
    await mounted(page);
    const seen = await page.evaluate(
      () => (window as unknown as { seenAttributes: string[] }).seenAttributes,
    );
    for (const value of [
      "data-look=terminal",
      "data-theme=dark",
      "data-density=compact",
      "data-endpoints=hidden",
    ]) {
      expect(seen).toContain(value);
    }
    for (const value of [
      "data-look=editorial",
      "data-theme=light",
      "data-density=regular",
      "data-endpoints=shown",
    ]) {
      expect(seen).not.toContain(value);
    }
    const { whileHeld, atMount } = await page.evaluate(() => {
      const w = window as unknown as { whileHeld: unknown; atMount: unknown };
      return { whileHeld: w.whileHeld, atMount: w.atMount };
    });
    expect(whileHeld).toEqual({ attributes: [null, null, null, null], mounted: false });
    expect(atMount).toEqual(["terminal", "dark", "compact", "hidden"]);
    expect(await stored(page, V2)).toBeNull();
  });

  test("a user who changed the density still gets a new default theme", async ({ page }) => {
    await serveDefaults(page, { theme: "light" });
    await page.goto("/tasks");
    await mounted(page);
    await openTweaks(page);
    await pickSegment(page, "Compact");
    await expect(html(page)).toHaveAttribute("data-density", "compact");
    expect(await choices(page)).toEqual({ density: "compact" });

    await serveDefaults(page, { theme: "dark" });
    await page.reload();
    await mounted(page);
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect(html(page)).toHaveAttribute("data-density", "compact");
  });

  test("v1 preferences are migrated and left untouched", async ({ page }) => {
    await serveDefaults(page, { theme: "dark" });
    await page.goto("/tasks");
    await mounted(page);
    const v1 = JSON.stringify({
      look: "industrial",
      theme: "light",
      density: "regular",
      accent: "default",
      showEndpoints: true,
    });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [V1, v1] as const);
    await page.reload();
    await mounted(page);
    await expect(html(page)).toHaveAttribute("data-look", "industrial");
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    expect(await choices(page)).toEqual({ look: "industrial" });
    expect(await stored(page, V1)).toBe(v1);
  });

  test("chips switched on stay on when the default hides them", async ({ page }) => {
    await serveDefaults(page, { showEndpoints: false });
    await page.goto("/tasks");
    await mounted(page);
    await expect(html(page)).toHaveAttribute("data-endpoints", "hidden");
    await openTweaks(page);
    await page.getByRole("switch", { name: "Show endpoints" }).click();
    await expect(html(page)).toHaveAttribute("data-endpoints", "shown");
    await page.reload();
    await mounted(page);
    await expect(html(page)).toHaveAttribute("data-endpoints", "shown");
  });

  test("Reset to defaults applies the deployment defaults at once", async ({ page }) => {
    await serveDefaults(page, { theme: "dark" });
    await page.goto("/tasks");
    await mounted(page);
    const v1 = JSON.stringify({ look: "industrial", accent: "cobalt" });
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [V1, v1] as const);
    await page.reload();
    await mounted(page);
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    await expect(html(page)).toHaveAttribute("data-look", "industrial");
    const accent = () => html(page).evaluate((el) => el.style.getPropertyValue("--accent"));
    expect(await accent()).toContain("oklch(");
    const connections = await stored(page, CONNECTIONS);
    expect(connections).not.toBeNull();

    await openTweaks(page);
    await page.getByRole("button", { name: "Reset to defaults" }).click();
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect(html(page)).toHaveAttribute("data-look", "editorial");
    expect(await accent()).toBe("");
    expect(await choices(page)).toEqual({});
    expect(await stored(page, CONNECTIONS)).toBe(connections);

    await page.reload();
    await mounted(page);
    await expect(html(page)).toHaveAttribute("data-look", "editorial");
    expect(await stored(page, V1)).toBe(v1);
  });
});
