/**
 * E2E — advanced server-side filters on /instances and /tasks.
 *
 * Deploys the loan-approval fixture into the TEST engine, starts three
 * instances with distinct business keys + process variables, then drives the
 * filter UI and asserts BOTH:
 *   1. the outgoing POST /query/* request body carries every active filter
 *      (the engine — not the browser — does the filtering), and
 *   2. the rendered rows are exactly the matching instances / tasks.
 * Cleanup cancels the started instances and removes the fixture deployment.
 * Only data created by this spec is touched.
 *
 * Per Pattern P-009: real engine; no mocks.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page, type Request, test } from "@playwright/test";

const FLOWABLE = "http://localhost:8080/flowable-rest/service";
const BASIC = `Basic ${Buffer.from("rest-admin:test").toString("base64")}`;
const FIXTURE_NAME = "loan-approval.bpmn20.xml";
const PROCESS_KEY = "loanApproval";
const RUN = Date.now();

interface Started {
  id: string;
  businessKey: string;
}

async function deleteFixtureDeployments() {
  const res = await fetch(`${FLOWABLE}/repository/deployments?name=${FIXTURE_NAME}&size=100`, {
    headers: { Authorization: BASIC },
  });
  if (!res.ok) return;
  const body = (await res.json()) as { data: { id: string }[] };
  for (const dep of body.data) {
    await fetch(`${FLOWABLE}/repository/deployments/${dep.id}?cascade=true`, {
      method: "DELETE",
      headers: { Authorization: BASIC },
    });
  }
}

async function uploadFixture(): Promise<void> {
  const xml = readFileSync(resolve(`e2e/fixtures/${FIXTURE_NAME}`));
  const form = new FormData();
  form.append("deployment", new Blob([xml], { type: "application/xml" }), FIXTURE_NAME);
  const res = await fetch(`${FLOWABLE}/repository/deployments`, {
    method: "POST",
    headers: { Authorization: BASIC },
    body: form,
  });
  if (!res.ok) throw new Error(`Fixture deploy failed: ${res.status} ${await res.text()}`);
}

async function start(
  businessKey: string,
  companyId: number,
  customerCode: string,
): Promise<Started> {
  const res = await fetch(`${FLOWABLE}/runtime/process-instances`, {
    method: "POST",
    headers: { Authorization: BASIC, "Content-Type": "application/json" },
    body: JSON.stringify({
      processDefinitionKey: PROCESS_KEY,
      businessKey,
      variables: [
        { name: "companyId", value: companyId, type: "integer" },
        { name: "customerCode", value: customerCode, type: "string" },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Start failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { id: string };
  return { id: body.id, businessKey };
}

async function cancel(id: string) {
  await fetch(`${FLOWABLE}/runtime/process-instances/${id}?deleteReason=e2e-cleanup`, {
    method: "DELETE",
    headers: { Authorization: BASIC },
  });
}

const queryBody = (req: Request) => JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
const waitForQuery = (page: Page, path: string) =>
  page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith(path));

let a: Started;
let b: Started;
let c: Started;

test.describe("advanced server-side filters", () => {
  test.beforeAll(async () => {
    await deleteFixtureDeployments();
    await uploadFixture();
    a = await start(`e2e-af-${RUN}-A`, 34, "GRUBER");
    b = await start(`e2e-af-${RUN}-B`, 35, "GRUBER");
    c = await start(`e2e-af-${RUN}-C`, 34, "OTHER");
  });

  test.afterAll(async () => {
    for (const s of [a, b, c]) if (s) await cancel(s.id);
    await deleteFixtureDeployments();
  });

  test("tasks and instances: a direct load / reload of the bare URL renders the list", async ({
    page,
  }) => {
    // Regression: `/tasks` used to carry a schema default (`assignee=all`) that
    // made the router rewrite the URL and abort the first load; the loader's
    // aborted fetch then blanked the page on every direct load.
    for (const path of ["/tasks", "/instances"]) {
      await page.goto(path);
      await expect(page.getByTestId("filters-result-count")).toContainText(/\d+ results?/, {
        timeout: 15_000,
      });
      await expect(
        page.locator("table.tbl, [data-testid='empty-state'], .empty-state").first(),
      ).toBeVisible();
      await page.reload();
      await expect(page.getByTestId("filters-result-count")).toContainText(/\d+ results?/, {
        timeout: 15_000,
      });
    }
  });

  test("instances: business key is sent to the engine and narrows the rows", async ({ page }) => {
    await page.goto("/instances");
    await page.getByTestId("filters-toggle").click();
    await page.getByTestId("filter-businessKey").fill(a.businessKey);
    const req = waitForQuery(page, "/query/process-instances");
    await page.getByTestId("filter-businessKey").press("Enter");
    expect(queryBody(await req)).toMatchObject({ processBusinessKey: a.businessKey, start: 0 });
    await expect(page.locator(`tr[data-instance-id="${a.id}"]`)).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.getByTestId("filters-result-count")).toContainText("1 result");
  });

  test("instances: definition key + two variable conditions (AND)", async ({ page }) => {
    await page.goto("/instances");
    await page.getByTestId("filters-toggle").click();
    await page.getByTestId("filters-reset").click();
    await page.getByTestId("advanced-toggle").click();
    await page.getByTestId("filter-processDefinitionKey").fill(PROCESS_KEY);
    for (const [name, type, value] of [
      ["companyId", "integer", "34"],
      ["customerCode", "string", "GRUBER"],
    ] as const) {
      await page.getByTestId("add-variable").click();
      const row = page.getByTestId("variable-filter-row").last();
      await row.getByTestId("variable-name").fill(name);
      await row.getByTestId("variable-type").selectOption(type);
      await row.getByTestId("variable-value").fill(value);
    }
    const req = waitForQuery(page, "/query/process-instances");
    await page.getByTestId("filters-apply").click();
    expect(queryBody(await req)).toMatchObject({
      processDefinitionKey: PROCESS_KEY,
      variables: [
        { name: "companyId", operation: "equals", value: 34, type: "integer" },
        { name: "customerCode", operation: "equals", value: "GRUBER", type: "string" },
      ],
    });
    await expect(page.locator(`tr[data-instance-id="${a.id}"]`)).toBeVisible();
    await expect(page.locator(`tr[data-instance-id="${b.id}"]`)).toHaveCount(0);
    await expect(page.locator(`tr[data-instance-id="${c.id}"]`)).toHaveCount(0);
  });

  test("instances: filters, page and sort survive opening a detail and going back", async ({
    page,
  }) => {
    await page.goto("/instances?sort=id&order=asc");
    await page.getByTestId("filters-toggle").click();
    await page.getByTestId("filters-reset").click();
    await page.getByTestId("filter-businessKey").fill(`e2e-af-${RUN}-%`);
    await page.getByTestId("filter-businessKey").press("Enter");
    await expect(page.locator("tbody tr")).toHaveCount(3);
    await page.locator(`tr[data-instance-id="${a.id}"] td`).first().click();
    await expect(page).toHaveURL(new RegExp(`/instances/${a.id}$`));
    const req = waitForQuery(page, "/query/process-instances");
    await page.goBack();
    expect(queryBody(await req)).toMatchObject({
      processBusinessKeyLike: `e2e-af-${RUN}-%`,
      sort: "id",
      order: "asc",
    });
    await expect(page.getByTestId("remove-chip-businessKey")).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(3);
  });

  test("tasks: process variable condition is sent as processInstanceVariables", async ({
    page,
  }) => {
    await page.goto("/tasks?assignee=all");
    await page.getByTestId("filters-toggle").click();
    await page.getByTestId("filters-reset").click();
    await page.getByTestId("add-variable").click();
    const row = page.getByTestId("variable-filter-row").last();
    await row.getByTestId("variable-scope").selectOption("process");
    await row.getByTestId("variable-name").fill("customerCode");
    await row.getByTestId("variable-value").fill("OTHER");
    const req = waitForQuery(page, "/query/tasks");
    await row.getByTestId("variable-value").press("Enter");
    expect(queryBody(await req)).toMatchObject({
      processInstanceVariables: [
        { name: "customerCode", operation: "equals", value: "OTHER", type: "string" },
      ],
    });
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toBeVisible();
    for (const link of await page.locator("tbody tr td a").allTextContents()) {
      expect(link).toBe(c.id);
    }
  });

  test("tasks: process instance id filter", async ({ page }) => {
    await page.goto("/tasks?assignee=all");
    await page.getByTestId("filters-toggle").click();
    await page.getByTestId("filters-reset").click();
    await page.getByTestId("filter-processInstanceId").fill(b.id);
    const req = waitForQuery(page, "/query/tasks");
    await page.getByTestId("filter-processInstanceId").press("Enter");
    expect(queryBody(await req)).toMatchObject({ processInstanceId: b.id });
    await expect(page.locator("tbody tr").first()).toBeVisible();
    for (const link of await page.locator("tbody tr td a").allTextContents()) {
      expect(link).toBe(b.id);
    }
  });

  test("pagination is server-side (start/size in the query body)", async ({ page }) => {
    await page.goto("/instances?size=25");
    const req = waitForQuery(page, "/query/process-instances");
    await page.reload();
    expect(queryBody(await req)).toMatchObject({ start: 0, size: 25 });
  });
});
