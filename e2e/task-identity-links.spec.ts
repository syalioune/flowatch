// SPDX-License-Identifier: Apache-2.0

/**
 * E2E — /tasks/$id Identity links panel.
 *
 * Uploads the loan-approval userTask fixture, starts an instance, adds a
 * candidate user and a candidate group to the task via REST, claims it,
 * then asserts the panel lists assignee + candidates in sorted order and
 * that the user cell navigates to /identity/users/$id.
 *
 * Per Pattern P-009: real engine; no mocks. Cleanup cancels the instance
 * and removes the fixture deployments regardless of outcome.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const FLOWABLE = "http://localhost:8080/flowable-rest/service";
const BASIC = `Basic ${Buffer.from("rest-admin:test").toString("base64")}`;
const FIXTURE_NAME = "loan-approval.bpmn20.xml";
const PROCESS_KEY = "loanApproval";

interface FlowablePage<T> {
  data: T[];
}
interface FlowableDeployment {
  id: string;
}
interface FlowableProcessInstance {
  id: string;
}
interface FlowableTask {
  id: string;
}

const json = { Authorization: BASIC, "Content-Type": "application/json" };

async function deleteFixtureDeployments() {
  const res = await fetch(`${FLOWABLE}/repository/deployments?name=${FIXTURE_NAME}&size=100`, {
    headers: { Authorization: BASIC },
  });
  if (!res.ok) return;
  const body = (await res.json()) as FlowablePage<FlowableDeployment>;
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

async function addIdentityLink(taskId: string, body: Record<string, string>): Promise<void> {
  const res = await fetch(`${FLOWABLE}/runtime/tasks/${taskId}/identitylinks`, {
    method: "POST",
    headers: json,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Identity link failed: ${res.status} ${await res.text()}`);
}

let instance: FlowableProcessInstance | null = null;
let taskId: string | null = null;

test.describe("/tasks/$id Identity links", () => {
  test.beforeAll(async () => {
    await deleteFixtureDeployments();
    await uploadFixture();
    const started = await fetch(`${FLOWABLE}/runtime/process-instances`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        processDefinitionKey: PROCESS_KEY,
        businessKey: `e2e-idl-${Date.now()}`,
      }),
    });
    if (!started.ok) throw new Error(`Start failed: ${started.status}`);
    instance = (await started.json()) as FlowableProcessInstance;
    const tasks = await fetch(`${FLOWABLE}/runtime/tasks?processInstanceId=${instance.id}`, {
      headers: { Authorization: BASIC },
    });
    const task = ((await tasks.json()) as FlowablePage<FlowableTask>).data[0];
    if (!task) throw new Error("Seed task not found");
    taskId = task.id;
    await addIdentityLink(taskId, { user: "kermit", type: "candidate" });
    await addIdentityLink(taskId, { group: "e2e-idl-group", type: "candidate" });
    await fetch(`${FLOWABLE}/runtime/tasks/${taskId}`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ action: "claim", assignee: "rest-admin" }),
    });
  });

  test.afterAll(async () => {
    if (instance) {
      await fetch(`${FLOWABLE}/runtime/process-instances/${instance.id}?deleteReason=e2e-cleanup`, {
        method: "DELETE",
        headers: { Authorization: BASIC },
      });
    }
    await deleteFixtureDeployments();
  });

  test("lists assignee and candidates, user links to identity detail", async ({ page }) => {
    expect(taskId).not.toBeNull();
    await page.goto(`/tasks/${taskId}`);

    const panel = page.getByTestId("task-identity-links-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("task-identity-link-row-assignee:u:rest-admin")).toBeVisible();
    await expect(panel.getByTestId("task-identity-link-row-candidate:u:kermit")).toBeVisible();
    const groupRow = panel.getByTestId("task-identity-link-row-candidate:g:e2e-idl-group");
    await expect(groupRow).toContainText("Group");

    // Sorted: assignee first, then candidate users before candidate groups.
    await expect(panel.locator("tbody tr")).toHaveCount(3);
    const types = await panel
      .locator("tbody tr")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-link-type")));
    expect(types).toEqual(["assignee", "candidate", "candidate"]);

    await panel.getByRole("link", { name: "kermit" }).click();
    await expect(page).toHaveURL(/\/identity\/users\/kermit$/);
  });
});
