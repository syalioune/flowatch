// SPDX-License-Identifier: Apache-2.0

/**
 * Unit suite for <TaskIdentityLinksPanel>: four states, 404 → empty state,
 * sort order (assignee → owner → candidate → participant → custom), and
 * user / group links to the identity detail pages.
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
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, FlowableError, type FlowableIdentityLink } from "../../api";
import { sortIdentityLinks, TaskIdentityLinksPanel } from "../TaskIdentityLinksPanel";

type ListFn = (taskId: string) => Promise<FlowableIdentityLink[]>;
type Host = { listTaskIdentityLinks: ListFn };

const LINKS: FlowableIdentityLink[] = [
  { user: null, group: "sales", type: "candidate" },
  { user: "kermit", group: null, type: "candidate" },
  { user: "fozzie", group: null, type: "owner" },
  { user: "piggy", group: null, type: "watcher" },
  { user: "gonzo", group: null, type: "assignee" },
  { user: "animal", group: null, type: "participant" },
];

function renderWithRouter(ui: React.ReactNode) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <>{ui}</>,
  });
  const userRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/identity/users/$id",
    component: () => <div>user page</div>,
  });
  const groupRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/identity/groups/$id",
    component: () => <div>group page</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, userRoute, groupRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

describe("sortIdentityLinks", () => {
  it("orders assignee, owner, candidate (users before groups), participant, then custom", () => {
    expect(sortIdentityLinks(LINKS).map((l) => `${l.type}:${l.user ?? l.group}`)).toEqual([
      "assignee:gonzo",
      "owner:fozzie",
      "candidate:kermit",
      "candidate:sales",
      "participant:animal",
      "watcher:piggy",
    ]);
  });
});

describe("<TaskIdentityLinksPanel>", () => {
  const realList = api.listTaskIdentityLinks;
  let listSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    listSpy = vi.fn();
    (api as unknown as Host).listTaskIdentityLinks = listSpy as unknown as ListFn;
  });

  afterEach(() => {
    (api as unknown as Host).listTaskIdentityLinks = realList;
    cleanup();
  });

  it("renders the loading skeleton while in-flight", async () => {
    listSpy.mockReturnValue(new Promise(() => undefined));
    renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() => expect(screen.getByTestId("table-skeleton")).toBeInTheDocument());
    expect(listSpy).toHaveBeenCalledWith("task-1");
  });

  it("renders the empty state for an empty array", async () => {
    listSpy.mockResolvedValue([]);
    renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() =>
      expect(screen.getByText("No identity links on this task.")).toBeInTheDocument(),
    );
  });

  it("treats a 404 as empty", async () => {
    listSpy.mockRejectedValue(new FlowableError("Not found", 404));
    renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() =>
      expect(screen.getByText("No identity links on this task.")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("error-box")).not.toBeInTheDocument();
  });

  it("renders ErrorBox on other failures", async () => {
    listSpy.mockRejectedValue(new FlowableError("Boom", 500));
    renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() => expect(screen.getByTestId("error-box")).toBeInTheDocument());
    expect(screen.getByText("Boom")).toBeInTheDocument();
  });

  it("renders sorted rows with type, kind and identity links", async () => {
    listSpy.mockResolvedValue(LINKS);
    renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() => expect(screen.getByText("gonzo")).toBeInTheDocument());

    const rows = screen
      .getByTestId("task-identity-links-panel")
      .querySelectorAll("tbody tr[data-link-type]");
    expect([...rows].map((r) => r.getAttribute("data-link-type"))).toEqual([
      "assignee",
      "owner",
      "candidate",
      "candidate",
      "participant",
      "watcher",
    ]);

    expect(screen.getByText("kermit").closest("a")).toHaveAttribute(
      "href",
      "/identity/users/kermit",
    );
    expect(screen.getByText("sales").closest("a")).toHaveAttribute(
      "href",
      "/identity/groups/sales",
    );
    const groupRow = screen.getByTestId("task-identity-link-row-candidate:g:sales");
    expect(groupRow).toHaveTextContent("Group");
  });

  it("navigates to the user detail page", async () => {
    listSpy.mockResolvedValue(LINKS);
    const router = renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() => expect(screen.getByText("gonzo")).toBeInTheDocument());
    await userEvent.click(screen.getByText("gonzo"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/identity/users/gonzo"));
  });

  it("refetches on refresh", async () => {
    listSpy.mockResolvedValue([]);
    renderWithRouter(<TaskIdentityLinksPanel taskId="task-1" />);
    await waitFor(() =>
      expect(screen.getByText("No identity links on this task.")).toBeInTheDocument(),
    );
    await userEvent.click(screen.getByTestId("task-identity-links-refresh"));
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
  });
});
