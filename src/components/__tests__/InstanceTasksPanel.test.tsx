// SPDX-License-Identifier: Apache-2.0

/**
 * Unit suite for <InstanceTasksPanel>: historic-task fetch per instance,
 * 404 → empty state, open tasks link to /tasks/$id, completed tasks don't.
 */

import "@testing-library/jest-dom/vitest";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, FlowableError, type FlowableHistoricTask, type FlowablePage } from "../../api";
import { fetchInstanceTasksOrNull, InstanceTasksPanel } from "../InstanceTasksPanel";

type ListFn = typeof api.listHistoricTasks;
type Host = { listHistoricTasks: ListFn };

const OPEN: FlowableHistoricTask = {
  id: "t-open",
  name: "Approve order",
  assignee: "kermit",
  priority: 50,
  createTime: "2026-05-26T10:00:00.000Z",
  processInstanceId: "pi-1",
};

const DONE: FlowableHistoricTask = {
  id: "t-done",
  name: "Check stock",
  priority: 50,
  createTime: "2026-05-26T09:00:00.000Z",
  endTime: "2026-05-26T09:30:00.000Z",
  durationInMillis: 1_800_000,
  processInstanceId: "pi-1",
};

const page = (data: FlowableHistoricTask[]): FlowablePage<FlowableHistoricTask> => ({
  data,
  total: data.length,
  start: 0,
  size: 200,
  sort: "startTime",
  order: "asc",
});

function renderWithRouter(ui: React.ReactNode) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <>{ui}</>,
  });
  const taskRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/tasks/$id",
    component: () => <div>task</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, taskRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(<RouterProvider router={router} />);
}

describe("InstanceTasksPanel", () => {
  const real = api.listHistoricTasks;
  let spy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    spy = vi.fn();
    (api as unknown as Host).listHistoricTasks = spy as unknown as ListFn;
  });

  afterEach(() => {
    (api as unknown as Host).listHistoricTasks = real;
    cleanup();
  });

  it("fetches historic tasks for the instance in start order", async () => {
    spy.mockResolvedValue(page([]));
    await fetchInstanceTasksOrNull("pi-1");
    expect(spy).toHaveBeenCalledWith({
      processInstanceId: "pi-1",
      size: 200,
      start: 0,
      sort: "startTime",
      order: "asc",
    });
  });

  it("walks every page so open tasks past the first 200 rows are counted", async () => {
    const row = (id: string, end?: string) =>
      ({ id, endTime: end }) as unknown as FlowableHistoricTask;
    const first = Array.from({ length: 200 }, (_, i) => row(`t${i}`, "2026-01-01T00:00:00Z"));
    spy.mockResolvedValueOnce({ ...page(first), total: 201 });
    spy.mockResolvedValueOnce({ ...page([row("open-1")]), total: 201 });
    const all = await fetchInstanceTasksOrNull("pi-1");
    expect(all).toHaveLength(201);
    expect(spy).toHaveBeenNthCalledWith(2, expect.objectContaining({ start: 200 }));
  });

  it("returns null on 404 and propagates other errors", async () => {
    spy.mockRejectedValueOnce(new FlowableError("Not found", 404));
    expect(await fetchInstanceTasksOrNull("pi-1")).toBeNull();
    spy.mockRejectedValueOnce(new FlowableError("Boom", 500));
    await expect(fetchInstanceTasksOrNull("pi-1")).rejects.toThrow("Boom");
  });

  it("renders the empty state when the instance has no tasks", async () => {
    spy.mockResolvedValue(page([]));
    renderWithRouter(<InstanceTasksPanel instanceId="pi-1" />);
    expect(await screen.findByText("No user tasks for this instance.")).toBeInTheDocument();
  });

  it("renders <ErrorBox> on a non-404 engine error", async () => {
    spy.mockRejectedValue(new FlowableError("Server explosion", 500));
    renderWithRouter(<InstanceTasksPanel instanceId="pi-1" />);
    expect(await screen.findByTestId("error-box")).toBeInTheDocument();
  });

  it("links open tasks to /tasks/$id and leaves completed tasks unlinked", async () => {
    spy.mockResolvedValue(page([DONE, OPEN]));
    renderWithRouter(<InstanceTasksPanel instanceId="pi-1" />);
    const link = await screen.findByRole("link", { name: "Approve order" });
    expect(link).toHaveAttribute("href", "/tasks/t-open");
    expect(screen.queryByRole("link", { name: "Check stock" })).toBeNull();
    expect(screen.getByTestId("instance-task-row-t-open")).toHaveAttribute("data-task-open", "1");
    expect(screen.getByTestId("instance-task-row-t-done")).toHaveAttribute("data-task-open", "0");
    await waitFor(() => expect(screen.getByText("Completed")).toBeInTheDocument());
    expect(screen.getByText("1 open / 2")).toBeInTheDocument();
  });
});
