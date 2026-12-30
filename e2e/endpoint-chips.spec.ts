// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — "Show endpoints" display preference (Story 41.1, FR-65).
 *
 * Every test gets a fresh browser context, so the preference starts unset. Storage
 * is never cleared through addInitScript: it would run again on reload and erase
 * the preference under test. Real engine; no mocks.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const FLOWABLE = "http://localhost:8080/flowable-rest/service";
const AUTH = { Authorization: `Basic ${Buffer.from("rest-admin:test").toString("base64")}` };
// Flowable names the deployment after the file, without its extension.
const NAME = "endpoint-chips-e2e";
const GROUP = "endpoint-chips-e2e-empty";

async function deleteTestDeployments() {
  const res = await fetch(`${FLOWABLE}/repository/deployments?name=${NAME}&size=100`, {
    headers: AUTH,
  });
  if (!res.ok) return;
  const body = (await res.json()) as { data: Array<{ id: string }> };
  for (const dep of body.data) {
    await fetch(`${FLOWABLE}/repository/deployments/${dep.id}?cascade=true`, {
      method: "DELETE",
      headers: AUTH,
    });
  }
}

async function deleteGroup() {
  await fetch(`${FLOWABLE}/identity/groups/${GROUP}`, { method: "DELETE", headers: AUTH });
}

async function deploy(): Promise<string> {
  const form = new FormData();
  const xml = readFileSync(resolve("e2e/fixtures/test-upload.bpmn"));
  form.append("deployment", new Blob([xml], { type: "application/xml" }), `${NAME}.bpmn`);
  const res = await fetch(`${FLOWABLE}/repository/deployments`, {
    method: "POST",
    headers: AUTH,
    body: form,
  });
  if (!res.ok) throw new Error(`Fixture deploy failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { id: string }).id;
}

const showEndpoints = (page: Page) => page.getByRole("switch", { name: "Show endpoints" });

// The panel closes after each use so that it never covers the page under test.
async function toggleEndpoints(page: Page) {
  await page.getByTestId("tweaks-toggle").click();
  await showEndpoints(page).click();
  await page.getByTestId("tweaks-toggle").click();
  await expect(page.getByTestId("tweaks-panel")).toBeHidden();
}

test.describe("Show endpoints preference (Story 41.1)", () => {
  // Tall enough that the open panel does not cover the Topbar palette button.
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeAll(deleteTestDeployments);
  test.afterAll(deleteTestDeployments);

  test("hides the chips across navigation and reload, and the Inspector still logs", async ({
    page,
  }) => {
    const chips = page.locator(".page-head-endpoints");
    await page.goto("/tasks");
    await expect(chips).toBeVisible();

    await page.getByTestId("tweaks-toggle").click();
    await expect(showEndpoints(page)).toHaveAttribute("aria-checked", "true");
    // Keyboard operation (AC 4).
    await showEndpoints(page).press("Space");
    await expect(showEndpoints(page)).toHaveAttribute("aria-checked", "false");
    await expect(chips).toBeHidden();
    await page.getByTestId("tweaks-toggle").click();

    await page.locator('a[href="/deployments"]').click();
    await expect(page).toHaveURL(/\/deployments$/);
    await expect(chips).toHaveCount(1);
    await expect(chips).toBeHidden();

    await page.reload();
    await expect(chips).toHaveCount(1);
    await expect(chips).toBeHidden();

    await page.getByTestId("inspector-toggle").click();
    const drawer = page.getByTestId("inspector-drawer");
    await expect(drawer).toHaveAttribute("data-open", "1");
    // The default tab prints the route's static endpoints; only this one lists real calls.
    await drawer.locator(".tab", { hasText: "Recent calls" }).click();
    await expect(
      drawer.locator("[data-entry-id]", { hasText: "/repository/deployments" }).first(),
    ).toBeVisible();
    // The open drawer covers the Topbar toggle.
    await drawer.getByRole("button", { name: "Close API Inspector" }).click();
    await expect(drawer).toHaveAttribute("data-open", "0");

    await toggleEndpoints(page);
    await expect(chips).toBeVisible();
  });

  for (const width of [1440, 900]) {
    test(`hides panel captions without moving the header buttons at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const id = await deploy();
      await page.goto(`/deployments/${id}`);
      // A named panel: panels load one by one, so "the first header with a button" shifts.
      const panel = page.getByTestId("deployment-bundled-processes-panel");
      const caption = panel.locator(".endpoint-caption-text");
      await expect(panel.getByTestId("bundled-processes-table")).toBeVisible({ timeout: 15_000 });
      await expect(caption).toBeVisible();
      // No y: hiding the chips above moves the whole panel up.
      const layout = async () => {
        const button = await panel.getByTestId("bundled-processes-refresh").boundingBox();
        const header = await panel.locator(".panel-hd").boundingBox();
        return { x: button?.x, width: button?.width, headerHeight: header?.height };
      };
      const before = await layout();
      expect(before.x).toBeGreaterThan(0);

      await toggleEndpoints(page);
      await expect(caption).toBeHidden();
      await expect.poll(layout).toEqual(before);
    });
  }

  test("hides the empty-state REST hint and keeps the rest of the text", async ({ page }) => {
    // A new group has no members, so its empty state does not depend on engine data.
    await deleteGroup();
    const res = await fetch(`${FLOWABLE}/identity/groups`, {
      method: "POST",
      headers: { ...AUTH, "Content-Type": "application/json" },
      body: JSON.stringify({ id: GROUP, name: GROUP, type: "assignment" }),
    });
    expect(res.ok).toBe(true);
    try {
      await page.goto(`/identity/groups/${GROUP}`);
      const empty = page.getByTestId("group-members-panel").getByTestId("empty-state");
      const hint = empty.locator(".endpoint-caption-text");
      await expect(hint).toBeVisible();

      await toggleEndpoints(page);
      await expect(hint).toBeHidden();
      await expect(empty).toContainText("Add users to this group with the 'Add user' action.");
    } finally {
      await deleteGroup();
    }
  });

  test("hides the BPMN drawer REST block", async ({ page }) => {
    await page.goto("/bpmn");
    // The Outline is the stable way to select an element (see bpmn-flowable-properties).
    await page
      .getByRole("button", { name: /StartEvent$/ })
      .first()
      .click();
    const block = page.locator(".endpoint-block");
    await expect(block).toBeVisible();

    await toggleEndpoints(page);
    await expect(block).toBeHidden();
  });
});
