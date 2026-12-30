// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — deployment configuration loaded at startup (Story 41.2, FR-66).
 *
 * `page.route` only replaces Flowatch's own static configuration file, never the
 * engine. The nginx behaviour of the published image is covered by
 * scripts/ci/check-image-brand.sh; this suite runs against the Vite dev server.
 */

import { expect, type Page, test } from "@playwright/test";

const CONFIG = "**/brand/flowatch.config.json";
const LONG_NAME = "Acme Corporation Workflow Operations Platform";
const STORAGE_KEY = "flowatch.connections.v1";
const AUTH_CONFIGS = [
  { kind: "basic", config: { username: "rest-admin", password: "test" } },
  { kind: "bearer", config: { token: "e2e-dummy-token" } },
  // A dummy issuer is enough: the provider contacts it only at sign-in.
  {
    kind: "oidc",
    config: { issuer: "http://localhost:9/realm", clientId: "e2e", scopes: ["openid"] },
  },
] as const;

const brandName = (page: Page) => page.locator(".brand-name");

const serveConfig = (page: Page, name: string, delayMs = 0) =>
  page.route(CONFIG, async (route) => {
    await new Promise((r) => setTimeout(r, delayMs));
    // The app may have given up on the request already.
    await route.fulfill({ json: { brand: { name } } }).catch(() => {});
  });

function configMessages(page: Page) {
  const messages: string[] = [];
  page.on("console", (m) => {
    if (m.text().includes("flowatch.config.json")) messages.push(`${m.type()}: ${m.text()}`);
  });
  return messages;
}

test.describe("Deployment configuration (Story 41.2)", () => {
  test("the shipped file changes nothing and logs nothing", async ({ page }) => {
    const messages = configMessages(page);
    const answered = page.waitForResponse(CONFIG);
    await page.goto("/tasks");
    expect(await (await answered).json()).toEqual({
      brand: {
        name: "Flowatch",
        showName: true,
        logo: { light: "flowatch-mark-light.svg", dark: "flowatch-mark-dark.svg" },
        favicon: "flowatch-favicon.svg",
        accent: {
          editorial: {
            light: { color: "oklch(52% 0.16 32)", on: "#fff", soft: "oklch(94% 0.04 32)" },
            dark: {
              color: "oklch(72% 0.16 32)",
              on: "oklch(18% 0.02 30)",
              soft: "oklch(28% 0.06 32)",
            },
          },
          terminal: {
            light: { color: "oklch(56% 0.21 264)", on: "#fff", soft: "oklch(94% 0.05 264)" },
            dark: {
              color: "oklch(72% 0.18 264)",
              on: "oklch(14% 0.02 260)",
              soft: "oklch(28% 0.08 264)",
            },
          },
          industrial: {
            light: { color: "oklch(52% 0.17 250)", on: "#fff", soft: "oklch(94% 0.045 250)" },
            dark: {
              color: "oklch(70% 0.18 250)",
              on: "oklch(15% 0.03 250)",
              soft: "oklch(28% 0.08 250)",
            },
          },
        },
      },
      defaults: { look: "editorial", theme: "light", density: "regular", showEndpoints: true },
    });
    await expect(brandName(page)).toHaveText("Flowatch");
    await expect(page).toHaveTitle("Tasks · Flowatch");
    expect(messages).toEqual([]);
  });

  test("a configured name is used in the sidebar and in every title", async ({ page }) => {
    await serveConfig(page, "Acme Workflow");
    await page.goto("/tasks");
    await expect(brandName(page)).toHaveText("Acme Workflow");
    await expect(page).toHaveTitle("Tasks · Acme Workflow");
    await page.locator('a[href="/deployments"]').click();
    await expect(page).toHaveTitle("Deployments · Acme Workflow");
  });

  test("a long name stays on one line with an ellipsis at 900 px", async ({ page }) => {
    await serveConfig(page, "Flowatch");
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto("/tasks");
    await expect(brandName(page)).toHaveText("Flowatch");
    const size = () =>
      page.locator(".brand").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height };
      });
    const before = await size();

    await page.unroute(CONFIG);
    await serveConfig(page, LONG_NAME);
    await page.reload();
    await expect(brandName(page)).toHaveText(LONG_NAME);
    await expect(brandName(page)).toHaveAttribute("title", LONG_NAME);
    expect(await brandName(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(brandName(page)).toHaveCSS("text-overflow", "ellipsis");
    expect(await size()).toEqual(before);
  });

  for (const authStrategyConfig of AUTH_CONFIGS) {
    test(`${authStrategyConfig.kind}: loaded before the first render`, async ({ page }) => {
      await page.addInitScript(
        ([key, auth]) => {
          localStorage.setItem(
            key,
            JSON.stringify({
              schemaVersion: 2,
              activeId: "e2e",
              connections: [
                {
                  id: "e2e",
                  label: "E2E",
                  baseUrl: "http://localhost:8080/flowable-rest/service",
                  username: "rest-admin",
                  password: "test",
                  authStrategyConfig: auth,
                },
              ],
            }),
          );
          const seen: string[] = [];
          (window as unknown as { brandNames: string[] }).brandNames = seen;
          new MutationObserver(() => {
            for (const el of document.querySelectorAll(".brand-name")) {
              seen.push(el.textContent ?? "");
            }
          }).observe(document, { childList: true, subtree: true, characterData: true });
        },
        [STORAGE_KEY, authStrategyConfig] as const,
      );
      await serveConfig(page, "Acme Workflow", 500);
      await page.goto("/tasks");
      await expect(brandName(page)).toHaveText("Acme Workflow");
      const seen = await page.evaluate(
        () => (window as unknown as { brandNames: string[] }).brandNames,
      );
      expect(seen).toContain("Acme Workflow");
      expect(seen).not.toContain("Flowatch");
    });
  }

  test("an answer after 1.5 s is too late: defaults and one warning", async ({ page }) => {
    const messages = configMessages(page);
    await serveConfig(page, "Acme Workflow", 1500);
    const settled = page.waitForTimeout(2000);
    await page.goto("/tasks");
    await expect(brandName(page)).toHaveText("Flowatch");
    await settled;
    await expect(brandName(page)).toHaveText("Flowatch");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/^warning: .*timed out/);
  });
});
