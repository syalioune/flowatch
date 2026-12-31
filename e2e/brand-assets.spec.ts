// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — brand name, logos and favicon (Story 41.4, FR-67).
 *
 * `page.route` only replaces Flowatch's own static files (configuration and
 * images) and, for the drift banner, the engine version. Served assets of the
 * published image are covered by scripts/ci/check-image-brand.sh.
 */

import { expect, type Page, test } from "@playwright/test";

const CONFIG = "**/brand/flowatch.config.json";
const NAME = "Acme Workflow";
const EXTERNAL = "cdn.example.com";
const LOOKS = ["editorial", "terminal", "industrial"] as const;

const svg = (width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#c33"/></svg>`;

const serveConfig = (page: Page, brand: object) =>
  page.route(CONFIG, (route) => route.fulfill({ json: { brand: { name: NAME, ...brand } } }));

/** `acme-*.svg` are served, `missing-*` answer 404. */
async function serveImages(page: Page, width = 100, height = 40) {
  await page.route("**/brand/acme-*.svg", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: svg(width, height) }),
  );
  await page.route("**/brand/missing-*", (route) => route.fulfill({ status: 404, body: "" }));
}

function configWarnings(page: Page) {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("flowatch.config.json")) warnings.push(m.text());
  });
  return warnings;
}

const setAttr = (page: Page, key: "theme" | "look", value: string) =>
  page.evaluate(
    ([k, v]) => {
      document.documentElement.dataset[k as string] = v;
    },
    [key, value],
  );

const loaded = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator(".brand-mark img")
        .evaluateAll(
          (imgs) => imgs.length > 0 && imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .toBe(true);

test.describe("Brand assets (Story 41.4)", () => {
  for (const [width, height] of [
    [100, 40],
    [600, 40],
  ] as const) {
    for (const showName of [true, false]) {
      test(`${width}×${height} logo follows the theme, showName ${showName}`, async ({ page }) => {
        await serveImages(page, width, height);
        await serveConfig(page, {
          showName,
          logo: { light: "acme-light.svg", dark: "acme-dark.svg" },
        });
        await page.goto("/tasks");
        await expect(page.locator(".brand-mark img").first()).toBeAttached();
        await loaded(page);

        for (const theme of ["light", "dark"]) {
          await setAttr(page, "theme", theme);
          const visible = page.locator(".brand-mark img:visible");
          await expect(visible).toHaveCount(1);
          await expect(visible).toHaveAttribute("src", new RegExp(`/brand/acme-${theme}\\.svg$`));
          await expect(visible).toHaveCSS("height", "26px");
          await expect(visible).toHaveCSS("object-fit", "contain");
          const box = await visible.boundingBox();
          const sidebar = await page.locator(".sidebar").boundingBox();
          if (!box || !sidebar) throw new Error("no box");
          expect(box.x + box.width).toBeLessThanOrEqual(sidebar.x + sidebar.width);
          if (width / height < 4) expect(box.width / box.height).toBeCloseTo(width / height, 1);
          else expect(box.width).toBeLessThanOrEqual(showName ? 120 : 200);
        }
      });
    }
  }

  test("showName false: the logo carries the name; a 404 logo shows it", async ({ page }) => {
    await serveImages(page);
    await serveConfig(page, { showName: false, logo: { light: "acme-light.svg" } });
    await page.goto("/tasks");
    await expect(page.locator(".brand").getByRole("img", { name: NAME })).toBeVisible();
    await expect(page.locator(".brand-name")).toHaveCount(0);
    await expect(page).toHaveTitle(`Tasks · ${NAME}`);

    await page.unroute(CONFIG);
    await serveConfig(page, { showName: false, logo: { light: "missing-logo.svg" } });
    await page.reload();
    await expect(page.locator(".brand-name")).toHaveText(NAME);
    await expect(page.locator(".brand-mark")).toHaveCount(0);
  });

  test("a failed logo does not cap the other theme's logo", async ({ page }) => {
    await serveImages(page, 600, 40);
    await serveConfig(page, {
      showName: false,
      logo: { light: "missing-logo.svg", dark: "acme-dark.svg" },
    });
    await page.goto("/tasks");
    await expect(page.locator(".brand-name")).toHaveCount(1);
    await setAttr(page, "theme", "dark");
    const logo = page.locator(".brand-mark img:visible");
    await expect.poll(async () => (await logo.boundingBox())?.width ?? 0).toBeGreaterThan(190);
  });

  test("an external logo or favicon is never requested", async ({ page }) => {
    const warnings = configWarnings(page);
    const requested: string[] = [];
    page.on("request", (r) => requested.push(r.url()));
    await serveImages(page);
    await serveConfig(page, {
      logo: { light: `https://${EXTERNAL}/logo.svg`, dark: "acme-dark.svg" },
      favicon: `//${EXTERNAL}/favicon.svg`,
    });
    await page.goto("/tasks");
    await loaded(page);
    await expect(page.locator(".brand-mark img")).toHaveAttribute("src", /acme-dark\.svg$/);
    // Positive control: the valid logo was requested, so the listener works.
    expect(requested.some((u) => u.endsWith("/brand/acme-dark.svg"))).toBe(true);
    expect(requested.filter((u) => u.includes(EXTERNAL))).toEqual([]);
    expect(warnings).toHaveLength(2);
    expect(warnings.join()).not.toContain(EXTERNAL);
  });

  test("a favicon that cannot be loaded falls back to the bundled one", async ({ page }) => {
    const warnings = configWarnings(page);
    await serveImages(page);
    await serveConfig(page, { favicon: "missing-favicon.svg" });
    await page.goto("/tasks");
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      /flowatch-favicon|^data:image/,
    );
    expect(warnings).toEqual([expect.stringContaining("brand.favicon: could not be loaded")]);
  });

  test("first load never shows the Flowatch brand", async ({ page }) => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(CONFIG, async (route) => {
      await gate;
      await route.fulfill({
        json: {
          brand: {
            name: NAME,
            logo: { light: "acme-light.svg", dark: "acme-dark.svg" },
            favicon: "acme-favicon.svg",
          },
        },
      });
    });
    await serveImages(page);
    await page.addInitScript(() => {
      const seen = { title: [] as string[], icon: [] as string[], brand: [] as string[] };
      (window as unknown as { seen: typeof seen }).seen = seen;
      new MutationObserver(() => {
        seen.title.push(document.title);
        const icon = document.querySelector('link[rel="icon"]')?.getAttribute("href");
        if (icon) seen.icon.push(icon);
        for (const el of document.querySelectorAll(".brand-name, .brand-tag")) {
          seen.brand.push(el.textContent ?? "");
        }
        for (const img of document.querySelectorAll(".brand-mark img")) {
          seen.brand.push(img.getAttribute("src") ?? "");
        }
      }).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
    });

    await page.goto("/tasks", { waitUntil: "commit" });
    // Read while the configuration is held back (the app waits at most 1 s).
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "data:,");
    expect(await page.title()).toBe("Loading…");
    release();

    await expect(page).toHaveTitle(`Tasks · ${NAME}`);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /acme-favicon\.svg$/);
    const seen = await page.evaluate(
      () => (window as unknown as { seen: Record<"title" | "icon" | "brand", string[]> }).seen,
    );
    expect(seen.title).toContain(`Tasks · ${NAME}`);
    expect(seen.brand).toContain(NAME);
    // Positive controls: without records the "never Flowatch" filters prove nothing.
    expect(seen.icon.some((i) => i.endsWith("/brand/acme-favicon.svg"))).toBe(true);
    expect(seen.brand.some((b) => b.endsWith("/brand/acme-light.svg"))).toBe(true);
    expect(seen.title.filter((t) => t.includes("Flowatch"))).toEqual([]);
    expect(seen.icon.filter((i) => i !== "data:," && !i.includes("/brand/acme-"))).toEqual([]);
    expect(seen.brand.filter((b) => b !== NAME && !b.includes("/brand/acme-"))).toEqual([]);
  });

  test("the shipped brand has its logos, icon and version tag in every look", async ({ page }) => {
    const warnings = configWarnings(page);
    await page.goto("/tasks");
    await expect(page.locator(".brand-mark img").first()).toHaveAttribute(
      "src",
      /\/brand\/flowatch-mark-light\.svg$/,
    );
    await loaded(page);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      /\/brand\/flowatch-favicon\.svg$/,
    );
    for (const look of LOOKS) {
      await setAttr(page, "look", look);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator(".brand-tag")).toHaveText(/^v\d+\.\d+/);
      const name = page.locator(".brand-name");
      expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      // A much longer version: compare text and box widths, since scrollWidth
      // and clientWidth are rounded and miss a sub-pixel cut.
      await page.locator(".brand-tag").evaluate((el) => {
        el.textContent = "v10.20.30-beta.400+build.123456789";
      });
      const cut = await name.evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        return text.getBoundingClientRect().width - el.getBoundingClientRect().width;
      });
      expect(cut).toBeLessThanOrEqual(0.01);
      await page.reload();
      await loaded(page);
      await expect(page.locator(".build-info")).toBeVisible();
    }
    expect(warnings).toEqual([]);
  });

  test("a company brand keeps the build footer, bpmn.io mark and drift banner", async ({
    page,
  }) => {
    await serveImages(page);
    await serveConfig(page, { logo: { light: "acme-light.svg" } });
    await page.route("**/flowable-rest/service/management/engine**", (route) =>
      route.fulfill({ json: { name: "Flowable", version: "7.99.0" } }),
    );
    await page.goto("/bpmn");
    await expect(page.locator(".bjs-powered-by")).toBeVisible();
    await expect(page.locator(".brand-tag")).toHaveCount(0);
    await expect(page.locator(".build-info")).toBeVisible();
    await expect(page.getByTestId("version-drift-banner")).toContainText(
      "Flowatch is tested against Flowable",
    );
  });
});
