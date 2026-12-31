// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — company accent colour (Story 41.5, FR-68).
 *
 * `page.route` only replaces Flowatch's own static configuration file, never the
 * engine. Colours are asserted as computed styles: the rules must win over
 * tokens.css, which class or attribute presence would not show.
 */

import { expect, type Page, test } from "@playwright/test";

const CONFIG = "**/brand/flowatch.config.json";
const LOOKS = ["editorial", "terminal", "industrial"] as const;

// The panel covers the Topbar buttons at 1280×720.
test.use({ viewport: { width: 1440, height: 900 } });

const BLUE = { color: "#0052cc", on: "#ffffff", soft: "#ddeeff" };
const BLUE_RGB = "rgb(0, 82, 204)";
const WHITE_RGB = "rgb(255, 255, 255)";
const SOFT_RGB = "rgb(221, 238, 255)";

async function open(page: Page, accent: unknown, look: string, theme = "light") {
  await page.unroute(CONFIG);
  await page.route(CONFIG, (route) =>
    route.fulfill({ json: { brand: { accent }, defaults: { look, theme } } }),
  );
  await page.goto("/identity");
  await expect(page.locator(".brand")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-look", look);
}

const createUser = (page: Page) => page.getByRole("button", { name: /create user/i }).first();

const token = (page: Page, name: string) =>
  page.locator("html").evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);

/** No screen marks a row as selected today, so set the attribute on a real row. */
async function selectedRowBackground(page: Page) {
  const row = page.locator(".tbl tbody tr").first();
  await row.evaluate((el) => el.setAttribute("data-selected", "1"));
  return row.locator("td").first();
}

/**
 * `.select:focus` draws the focus ring with the accent. The modeler toolbar always
 * has a select; the list pager has none on an empty engine, as in CI.
 */
async function focusedSelect(page: Page) {
  await page.locator('a[href="/bpmn"]').click();
  const select = page.getByTestId("bpmn-definition-dropdown");
  await expect(select).toBeVisible();
  await select.focus();
  return select;
}

test.describe("Brand accent colour (Story 41.5)", () => {
  for (const look of LOOKS) {
    test(`${look}: button, selected row and focus ring use the accent`, async ({ page }) => {
      await open(page, { light: BLUE }, look);
      await expect(createUser(page)).toHaveCSS("background-color", BLUE_RGB);
      await expect(createUser(page)).toHaveCSS("color", WHITE_RGB);
      await expect(await selectedRowBackground(page)).toHaveCSS("background-color", SOFT_RGB);
      await expect(await focusedSelect(page)).toHaveCSS("border-top-color", BLUE_RGB);
    });
  }

  test("a destructive button keeps its own text colour", async ({ page }) => {
    await open(page, { dark: { color: "#0052cc", on: "#ffffff" } }, "terminal", "dark");
    const button = createUser(page);
    await expect(button).toHaveCSS("color", WHITE_RGB);
    await button.evaluate((el) => el.setAttribute("data-variant", "danger-strong"));
    await expect(button).toHaveCSS("background-color", "oklch(0.72 0.19 27)");
    await expect(button).toHaveCSS("color", "oklch(0.14 0.02 260)");
  });

  test("a derived `soft` tints the selected row with the accent", async ({ page }) => {
    await open(page, { dark: { color: "#6ea8ff", on: "#0b1a33" } }, "terminal", "dark");
    await expect(createUser(page)).toHaveCSS("background-color", "rgb(110, 168, 255)");
    const soft = await token(page, "--accent-soft");
    expect(soft).toMatch(/^#[0-9a-f]{6}$/);
    const n = Number.parseInt(soft.slice(1), 16);
    await expect(await selectedRowBackground(page)).toHaveCSS(
      "background-color",
      `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`,
    );
  });

  test("a look's own accent wins; the other theme keeps Flowatch's", async ({ page }) => {
    const accent = { light: BLUE, terminal: { light: { color: "oklch(45% 0.1 150)" } } };
    await open(page, accent, "terminal");
    await expect(createUser(page)).toHaveCSS("background-color", "oklch(0.45 0.1 150)");

    await open(page, accent, "editorial");
    await expect(createUser(page)).toHaveCSS("background-color", BLUE_RGB);

    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(createUser(page)).toHaveCSS("background-color", "oklch(0.72 0.16 32)");
  });

  test("a palette wins with the look's soft and fg; Default restores", async ({ page }) => {
    await open(page, { light: BLUE }, "editorial");
    await expect(createUser(page)).toHaveCSS("background-color", BLUE_RGB);
    await page.getByTestId("tweaks-toggle").click();
    const palette = page.getByTestId("tweaks-panel").locator("select");

    await palette.selectOption("emerald");
    await expect(createUser(page)).toHaveCSS("background-color", "oklch(0.54 0.15 155)");
    expect(await token(page, "--accent-soft")).toBe("oklch(94% 0.04 32)");
    expect(await token(page, "--accent-fg")).toBe("#fff");

    await palette.selectOption("default");
    await expect(createUser(page)).toHaveCSS("background-color", BLUE_RGB);
    expect(await token(page, "--accent-soft")).toBe("#ddeeff");
  });

  test("a low-contrast accent is applied and warned about", async ({ page }) => {
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning" && m.text().includes("brand.accent")) warnings.push(m.text());
    });
    await open(page, { terminal: { light: { color: "#eeeeee", on: "#000000" } } }, "terminal");
    await expect(createUser(page)).toHaveCSS("background-color", "rgb(238, 238, 238)");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /brand\.accent: terminal light, accent on page background: \d\.\d\d:1, needs 4\.5:1/,
    );
  });
});
