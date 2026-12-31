// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — company page background (Story 41.7, FR-69).
 *
 * `page.route` only replaces Flowatch's own static configuration file, never the
 * engine. Colours are asserted as computed styles, as in brand-accent.spec.ts.
 */

import { expect, type Page, test } from "@playwright/test";

const CONFIG = "**/brand/flowatch.config.json";
const LOOKS = ["editorial", "terminal", "industrial"] as const;
const WHITE = "rgb(255, 255, 255)";
/** Four per cent of a near-black text colour in white, whatever the look. */
const NEAR_F6 = /^rgb\(24[56], 246, 246\)$/;

// The panel covers the Topbar buttons at 1280×720.
test.use({ viewport: { width: 1440, height: 900 } });

async function open(page: Page, brand: object, look: string, theme = "light") {
  await page.unroute(CONFIG);
  await page.route(CONFIG, (route) =>
    route.fulfill({ json: { brand, defaults: { look, theme } } }),
  );
  await page.goto("/");
  await expect(page.locator(".kpi").first()).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-look", look);
}

const surface = (page: Page, selector: string) => page.locator(selector).first();

test.describe("Brand page background (Story 41.7)", () => {
  for (const look of LOOKS) {
    test(`${look}: page, top bar, cards and sidebar follow the background`, async ({ page }) => {
      const warnings: string[] = [];
      page.on("console", (m) => {
        if (m.text().includes("[flowatch]")) warnings.push(m.text());
      });
      const accent = { light: { color: "#000091", on: "#ffffff" } };
      await open(page, { background: { light: { color: "#ffffff" } }, accent }, look);
      for (const selector of [".main", ".topbar", ".kpi"]) {
        await expect(surface(page, selector)).toHaveCSS("background-color", WHITE);
      }
      await expect(surface(page, ".sidebar")).toHaveCSS("background-color", NEAR_F6);
      const link = page.locator('a[href="/tasks"]').first();
      await link.hover();
      await expect(link).toHaveCSS("background-color", /^rgb\(24[12], 241, 24[12]\)$/);
      expect(warnings).toEqual([]);
    });
  }

  test("card borders follow a dark background", async ({ page }) => {
    await open(page, { background: { dark: { color: "#161616" } } }, "terminal", "dark");
    await expect(surface(page, ".main")).toHaveCSS("background-color", "rgb(22, 22, 22)");
    await expect(surface(page, ".kpi")).toHaveCSS(
      "border-top-color",
      /^rgb\(4[7-9], 4[7-9], 4[7-9]\)$/,
    );
  });

  test("a look's own entry wins; `sunken` sets the sidebar", async ({ page }) => {
    const background = {
      light: { color: "#ffffff" },
      terminal: { light: { color: "#fafafa", sunken: "#eeeeee" } },
    };
    await open(page, { background }, "terminal");
    await expect(surface(page, ".main")).toHaveCSS("background-color", "rgb(250, 250, 250)");
    await expect(surface(page, ".sidebar")).toHaveCSS("background-color", "rgb(238, 238, 238)");
    await open(page, { background }, "industrial");
    await expect(surface(page, ".main")).toHaveCSS("background-color", WHITE);
  });

  test("the other theme keeps the look's own surfaces", async ({ page }) => {
    await open(page, { background: { light: { color: "#ffffff" } } }, "editorial");
    await expect(surface(page, ".main")).toHaveCSS("background-color", WHITE);
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(surface(page, ".main")).toHaveCSS("background-color", "oklch(0.18 0.005 80)");
    await expect(surface(page, ".sidebar")).toHaveCSS("background-color", "oklch(0.15 0.005 80)");
  });

  test("an accent palette does not change the background", async ({ page }) => {
    await open(page, { background: { light: { color: "#ffffff" } } }, "editorial");
    await page.getByTestId("tweaks-toggle").click();
    await page.getByTestId("tweaks-panel").locator("select").selectOption("emerald");
    await expect(page.locator("html")).toHaveAttribute("data-accent", "emerald");
    await expect(surface(page, ".main")).toHaveCSS("background-color", WHITE);
    await expect(surface(page, ".sidebar")).toHaveCSS("background-color", NEAR_F6);
  });
});
