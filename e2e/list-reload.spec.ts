// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — overlapping list reloads and connection switches on /instances and
 * /tasks (Story 40.14 AC 8 + AC 9).
 *
 * List queries are only DELAYED with `page.route`; every answer comes from the
 * real engine. The overlap filters match nothing on purpose, so the last reload
 * is recognised by its request body and by the empty list. One instance with one
 * open task is created, so that "the old rows are gone" cannot pass on an empty
 * engine; its deployment is removed at the end.
 *
 * Only the version check is ever answered here, and only in "slow version check".
 *
 * While a load is pending the router can keep the old panel hidden next to a
 * second one, hence the visible-only locators.
 */

import { expect, type Page, type Request, test } from "@playwright/test";

const QUERY = "**/flowable-rest/service/query/**";
const ROWS = "tbody tr[data-instance-id], tbody tr[data-task-id]";
const ENGINE = "http://localhost:8080/flowable-rest/service";
const AUTH = { Authorization: `Basic ${Buffer.from("rest-admin:test").toString("base64")}` };
const PROCESS_KEY = `listReload${Date.now()}_${process.pid}`;
const STORAGE_KEY = "flowatch.connections.v1";
const SCREENS = [
  { path: "/instances", query: "/query/process-instances", field: "processBusinessKey" },
  { path: "/tasks", query: "/query/tasks", field: "processInstanceBusinessKey" },
] as const;

const shown = (page: Page, testId: string) =>
  page.getByTestId(testId).filter({ visible: true }).first();
const bodyOf = (r: Request) => JSON.parse(r.postData() ?? "{}") as Record<string, unknown>;
const listLoaded = (page: Page) =>
  expect(shown(page, "filters-result-count")).toContainText(/\d+ results?/, { timeout: 15_000 });

/** Delay list queries; an aborted request can no longer be continued. */
const delayQueries = (page: Page, ms: number) =>
  page.route(QUERY, async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => {});
  });

function watch(page: Page) {
  const errors: string[] = [];
  const answered: Request[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfinished", (r) => {
    if (r.method() === "POST" && r.url().includes("/query/")) answered.push(r);
  });
  return { errors, answered };
}

const applyBusinessKey = async (page: Page, value: string) => {
  await shown(page, "filter-businessKey").fill(value);
  await shown(page, "filter-businessKey").press("Enter");
};

let deploymentId = "";

test.beforeAll(async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="http://flowatch.test/e2e">
  <process id="${PROCESS_KEY}" isExecutable="true">
    <startEvent id="start"/><sequenceFlow id="f1" sourceRef="start" targetRef="wait"/>
    <userTask id="wait" name="List reload"/><sequenceFlow id="f2" sourceRef="wait" targetRef="end"/>
    <endEvent id="end"/>
  </process>
</definitions>`;
  const form = new FormData();
  form.append("deployment", new Blob([xml], { type: "application/xml" }), `${PROCESS_KEY}.bpmn`);
  const deployed = await fetch(`${ENGINE}/repository/deployments`, {
    method: "POST",
    headers: AUTH,
    body: form,
  });
  if (!deployed.ok) throw new Error(`Deploy failed: ${deployed.status}`);
  deploymentId = ((await deployed.json()) as { id: string }).id;
  const started = await fetch(`${ENGINE}/runtime/process-instances`, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({ processDefinitionKey: PROCESS_KEY }),
  });
  if (!started.ok) throw new Error(`Start failed: ${started.status}`);
});

test.afterAll(async () => {
  if (!deploymentId) return;
  await fetch(`${ENGINE}/repository/deployments/${deploymentId}?cascade=true`, {
    method: "DELETE",
    headers: AUTH,
  });
});

test.describe("overlapping list reloads", () => {
  for (const { path, query, field } of SCREENS) {
    for (const search of ["", "?page=2"]) {
      test(`${path}${search}: the last of two filters is queried and shown`, async ({ page }) => {
        const { errors, answered } = watch(page);
        await page.goto(`${path}${search}`);
        await listLoaded(page);
        await shown(page, "filters-toggle").click();
        await delayQueries(page, 800);
        await applyBusinessKey(page, "e2e-overlap-first");
        await page.waitForTimeout(200);
        await applyBusinessKey(page, "e2e-overlap-last");

        await expect
          .poll(() => answered.map((r) => bodyOf(r)[field]), { timeout: 10_000 })
          .toContain("e2e-overlap-last");
        expect(answered.map((r) => bodyOf(r)[field])).not.toContain("e2e-overlap-first");
        const last = answered.at(-1) as Request;
        expect(last.url()).toContain(query);
        expect(bodyOf(last)).toMatchObject({
          [field]: "e2e-overlap-last",
          start: 0,
        });
        await expect(shown(page, "filters-result-count")).toHaveText("0 results");
        await expect(shown(page, "remove-chip-businessKey")).toBeVisible();
        await expect(page.locator("table.tbl tbody tr")).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }

    test(`${path}: leaving the page aborts the query`, async ({ page }) => {
      const { errors, answered } = watch(page);
      const failed: string[] = [];
      page.on("requestfailed", (r) => failed.push(r.url()));
      await page.goto(path);
      await listLoaded(page);
      const before = answered.length;
      await delayQueries(page, 1500);
      // Two reloads, so the abort must also work after an overlap.
      await page.getByRole("button", { name: "Refresh" }).click();
      await page.waitForTimeout(150);
      await page.getByRole("button", { name: "Refresh" }).click();
      await page.waitForTimeout(150);
      await page.locator('a[href="/deployments"]').first().click();
      await expect(page).toHaveURL(/\/deployments$/);
      await expect.poll(() => failed.filter((u) => u.includes("/query/")).length).toBe(2);
      await page.waitForTimeout(1600);
      expect(answered).toHaveLength(before);
      expect(errors).toEqual([]);
    });
  }
});

test.describe("status control during a slow reload", () => {
  for (const { path } of SCREENS) {
    test(`${path}: after two quick arrow presses the last status wins`, async ({ page }) => {
      const { errors, answered } = watch(page);
      await page.goto(path);
      await listLoaded(page);
      const before = answered.length;
      await delayQueries(page, 800);
      await page.getByRole("radio", { checked: true }).focus();
      await page.keyboard.press("ArrowRight"); // Completed
      await page.waitForTimeout(150);
      await page.keyboard.press("ArrowRight"); // All
      await expect.poll(() => answered.length).toBe(before + 1);
      const last = answered.at(-1) as Request;
      expect(last.url()).toContain("/query/historic-");
      expect(bodyOf(last)).not.toHaveProperty("finished");
      await expect(shown(page, "status-switch-all")).toBeChecked();
      await expect(shown(page, "status-switch-all")).toBeFocused();
      await listLoaded(page);
      expect(errors).toEqual([]);
    });

    // Over the router's 1 s pendingMs the old panel is hidden, which drops the focus.
    test(`${path}: the focus is back on the control after a slow page change`, async ({ page }) => {
      const { errors, answered } = watch(page);
      await page.goto(`${path}?page=2`);
      await listLoaded(page);
      const before = answered.length;
      await delayQueries(page, 2000);
      await shown(page, "status-switch-completed").click();
      await expect(shown(page, "filters-result-count")).toHaveText("Loading…");
      await expect.poll(() => answered.length).toBe(before + 1);
      await listLoaded(page);
      await expect(page.getByTestId("status-switch")).toHaveCount(1);
      await expect(page.getByTestId("status-switch-completed")).toBeFocused();
      await expect(page.getByTestId("filters-count-announcer")).toHaveText(/\d+ results?/);
      expect(errors).toEqual([]);
    });
  }

  // The router reports a reload of the same URL as finished while it still runs.
  test("the old count is neither shown nor announced while the new query runs", async ({
    page,
  }) => {
    await page.goto("/instances");
    await listLoaded(page);
    const announcer = page.getByTestId("filters-count-announcer");
    await expect(announcer).toHaveText(/\d+ results?/);
    await delayQueries(page, 2500);
    await page.getByTestId("status-switch-completed").click();
    await page.waitForTimeout(1800);
    await expect(page.getByTestId("filters-result-count")).toHaveText("Loading…", { timeout: 100 });
    await expect(announcer).toHaveText("", { timeout: 100 });
    await expect(announcer).toHaveText(/\d+ results?/);
  });
});

test.describe("connection switch", () => {
  const conn = (id: string, label: string, host: string) => ({
    id,
    label,
    baseUrl: `http://${host}/flowable-rest/service`,
    username: "rest-admin",
    password: "test",
    tenantId: "",
  });
  const seed = (page: Page, otherHost: string) =>
    page.addInitScript(
      ([key, state]) => localStorage.setItem(key as string, state as string),
      [
        STORAGE_KEY,
        JSON.stringify({
          schemaVersion: 2,
          activeId: "a",
          connections: [conn("a", "Engine A", "localhost:8080"), conn("b", "Engine B", otherHost)],
        }),
      ],
    );
  const switchTo = async (page: Page, label: string) => {
    await page.getByTestId("connection-switch").click();
    await page.getByTestId("connection-picker-popover").locator("li", { hasText: label }).click();
    await expect(page.getByTestId("connection-switch-label")).toHaveText(label);
  };

  const edit = async (page: Page, field: string, value: string) => {
    await page.locator('button[aria-label="Connection settings"]').click();
    await page.getByTestId("edit-connection-a").click();
    await page.getByTestId(field).fill(value);
    await page.getByTestId("edit-connection-submit").click();
    await expect(page.getByTestId("edit-connection-modal")).toBeHidden();
    await page.getByRole("button", { name: "Close Settings" }).click();
  };

  for (const { path, query } of SCREENS) {
    test(`${path}: a new URL of the active connection is used at once, from page 1`, async ({
      page,
    }) => {
      const { errors, answered } = watch(page);
      await seed(page, "127.0.0.1:8080");
      await page.goto(`${path}?page=2`);
      await listLoaded(page);
      const before = answered.length;
      await edit(page, "edit-connection-base-url", "http://127.0.0.1:8080/flowable-rest/service");
      await expect.poll(() => answered.length).toBeGreaterThan(before);
      await listLoaded(page);
      for (const r of answered.slice(before)) {
        expect(r.url()).toMatch(/^http:\/\/127\.0\.0\.1:8080/);
        expect(bodyOf(r)).toMatchObject({ start: 0 });
      }
      await expect(page).toHaveURL(/page=1\b/);
      await expect(page.locator(ROWS)).not.toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test(`${path}: the new engine is queried and old rows are not shown`, async ({ page }) => {
      const { errors } = watch(page);
      await seed(page, "127.0.0.1:8080");
      await page.goto(path);
      await listLoaded(page);
      await expect(page.locator(ROWS)).not.toHaveCount(0);
      await delayQueries(page, 700);
      const req = page.waitForRequest(
        (r) => r.method() === "POST" && r.url().startsWith("http://127.0.0.1:8080"),
        { timeout: 10_000 },
      );
      await switchTo(page, "Engine B");
      // Still loading: nothing of the previous connection may be on screen.
      await expect(page.locator(ROWS)).toHaveCount(0, { timeout: 500 });
      expect((await req).url()).toContain(query);
      await listLoaded(page);
      await expect(page.locator(ROWS)).not.toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test(`${path}: an unreachable engine shows its error, and switching back recovers`, async ({
      page,
    }) => {
      await seed(page, "localhost:9999");
      await page.goto(path);
      await listLoaded(page);
      await expect(page.locator(ROWS)).not.toHaveCount(0);
      await switchTo(page, "Engine B");
      await expect(page.locator(".error-box, [data-testid='error-box']").first()).toBeVisible();
      await expect(page.locator(ROWS)).toHaveCount(0);
      await switchTo(page, "Engine A");
      await listLoaded(page);
      await expect(page.locator(".error-box, [data-testid='error-box']")).toHaveCount(0);
    });
  }

  test("a Cancel dialog does not come back over the rows of another connection", async ({
    page,
  }) => {
    await seed(page, "127.0.0.1:8080");
    await page.goto("/instances");
    await listLoaded(page);
    await page.getByTestId("row-action-trigger").first().click();
    await page.getByRole("menuitem", { name: "Cancel" }).click();
    await expect(page.getByTestId("cancel-instance-modal")).toBeVisible();
    // The backdrop covers the switcher, so report the switch directly.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("conn:config-changed")));
    await expect(page.getByTestId("cancel-instance-modal")).toHaveCount(0);
    await listLoaded(page);
    await expect(page.locator(ROWS)).not.toHaveCount(0);
    await expect(page.getByTestId("cancel-instance-modal")).toHaveCount(0);
  });

  test("editing the connection drops its filters only when its target changes", async ({
    page,
  }) => {
    await seed(page, "127.0.0.1:8080");
    await page.goto("/instances");
    await listLoaded(page);
    await shown(page, "filters-toggle").click();
    await applyBusinessKey(page, "e2e-kept");
    await expect(shown(page, "filters-result-count")).toHaveText("0 results");
    // The first save also adds the auth config the seeded connection lacks.
    await edit(page, "edit-connection-label", "Engine A2");
    await expect(page.getByTestId("remove-chip-businessKey")).toBeVisible();

    const req = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/query/"));
    await edit(page, "edit-connection-api-key", "k");
    expect(bodyOf(await req)).not.toHaveProperty("processBusinessKey");
    expect((await req).headers()["x-apikey"]).toBe("k");
    await expect(page.getByTestId("remove-chip-businessKey")).toHaveCount(0);
  });
});

// A failed check is repeated by every reload, and the sort check waits for it.
test.describe("slow version check", () => {
  const slowCheck = (page: Page, ms: number) =>
    page.route("**/flowable-rest/service/management/engine**", async (route) => {
      await new Promise((r) => setTimeout(r, ms));
      await route
        .fulfill({ status: 503, contentType: "text/plain", body: "version check down" })
        .catch(() => {});
    });

  for (const { path } of SCREENS) {
    test(`${path}: a switch shows loading during the check, and does not pull back`, async ({
      page,
    }) => {
      const { errors } = watch(page);
      await slowCheck(page, 1500);
      await page.goto(`${path}?page=2`);
      await listLoaded(page);
      await shown(page, "status-switch-completed").click();
      await expect(shown(page, "filters-result-count")).toHaveText("Loading…", { timeout: 500 });
      await page.locator('a[href="/deployments"]').first().click();
      await expect(page).toHaveURL(/\/deployments$/);
      await page.waitForTimeout(3500);
      await expect(page).toHaveURL(/\/deployments$/);
      expect(errors).toEqual([]);
    });
  }
});

test("/tasks: the status control does not throw on an invalid quick filter", async ({ page }) => {
  const errors: string[] = [];
  await page.goto("/tasks?assignee=nobody");
  await expect(page.getByTestId("error-box")).toBeVisible();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.getByTestId("status-switch-completed").click();
  await expect(page.getByTestId("status-switch-completed")).toBeChecked();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("error-box")).toBeVisible();
  expect(errors.filter((e) => /ZodError/.test(e))).toEqual([]);
});
