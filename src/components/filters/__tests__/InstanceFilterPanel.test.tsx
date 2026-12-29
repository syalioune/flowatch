// SPDX-License-Identifier: Apache-2.0

import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capabilitiesFor } from "../../../lib/filters/engine-capabilities";
import {
  clearFilterSessions,
  getFilterSession,
  updateFilterSession,
} from "../../../lib/filters/filter-store";
import {
  emptyInstanceFilters,
  emptyTaskFilters,
  type InstanceFilters,
  type TaskFilters,
} from "../../../lib/filters/query-builders";
import { draftIssues, InstanceFilterPanel } from "../InstanceFilterPanel";
import { TaskFilterPanel } from "../TaskFilterPanel";

const CAPS_72 = capabilitiesFor("7.2.0");
const CAPS_67 = capabilitiesFor("6.7.2");

beforeEach(() => clearFilterSessions());
afterEach(() => cleanup());

const applyInstance = (patch: Partial<InstanceFilters>) =>
  updateFilterSession("instances", emptyInstanceFilters, (s) => {
    const f = { ...emptyInstanceFilters(), ...patch };
    return { ...s, applied: f, draft: f };
  });

const openPanel = async () => {
  await userEvent.click(screen.getByTestId("filters-toggle"));
};

describe("<InstanceFilterPanel>", () => {
  it("status control: shows the applied status, not counted as an active filter", () => {
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={vi.fn()} />);
    expect(screen.getByRole("radiogroup", { name: "Status:" })).toBeTruthy();
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "Running",
      "Completed",
      "All",
    ]);
    expect(screen.getByRole("radio", { checked: true })).toHaveTextContent("Running");
    expect(screen.queryByTestId("filters-active-count")).toBeNull();
  });

  it("a switch applies at once and keeps the other applied filters", async () => {
    const reload = vi.fn();
    applyInstance({ businessKey: "BK" });
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={reload} />);
    await userEvent.click(screen.getByTestId("status-switch-completed"));
    expect(reload).toHaveBeenCalledTimes(1);
    const s = getFilterSession("instances", emptyInstanceFilters);
    expect(s.applied).toEqual({
      ...emptyInstanceFilters(),
      businessKey: "BK",
      status: "completed",
    });
    expect(s.draft).toEqual(s.applied);
    expect(screen.queryByTestId("remove-chip-status")).toBeNull();
    // The selected status again: nothing to do.
    await userEvent.click(screen.getByTestId("status-switch-completed"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a switch keeps unapplied edits pending and overrides an unapplied status", async () => {
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={vi.fn()} />);
    await openPanel();
    await userEvent.type(screen.getByTestId("filter-businessKey"), "draft");
    await userEvent.selectOptions(screen.getByTestId("filter-status"), "suspended");
    await userEvent.click(screen.getByTestId("status-switch-all"));
    const s = getFilterSession("instances", emptyInstanceFilters);
    expect(s.applied).toMatchObject({ businessKey: "", status: "all" });
    expect(s.draft).toMatchObject({ businessKey: "draft", status: "all" });
    expect(screen.getByTestId("filter-status")).toHaveValue("all");
    expect(screen.getByText(/Unapplied changes/)).toBeTruthy();
  });

  it("a status the applied filters cannot run with is refused with the panel's reason", async () => {
    const reload = vi.fn();
    applyInstance({ status: "completed", finishedAfter: "2026-01-01T00:00" });
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={reload} />);
    const running = screen.getByTestId("status-switch-running");
    expect(running).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(running);
    expect(reload).not.toHaveBeenCalled();
    expect(getFilterSession("instances", emptyInstanceFilters).applied.status).toBe("completed");
    const reason = draftIssues(
      { ...getFilterSession("instances", emptyInstanceFilters).applied, status: "running" },
      CAPS_72,
    )[0]?.message as string;
    expect(within(screen.getByTestId("status-refused")).getByText(reason)).toBeTruthy();
    // The reason goes away with the filter, and does not come back with it.
    await userEvent.click(screen.getByTestId("remove-chip-finishedAfter"));
    expect(screen.queryByTestId("status-issues")).toBeNull();
    expect(running).not.toHaveAttribute("aria-disabled");
    act(() => applyInstance({ status: "completed", finishedAfter: "2026-01-01T00:00" }));
    expect(running).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByTestId("status-issues")).toBeNull();
  });

  it("a successful switch clears the reason of a refused one", async () => {
    applyInstance({ status: "completed", finishedAfter: "2026-01-01T00:00" });
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={vi.fn()} />);
    await userEvent.click(screen.getByTestId("status-switch-running"));
    expect(screen.getByTestId("status-issues")).toBeTruthy();
    await userEvent.click(screen.getByTestId("status-switch-all"));
    expect(screen.queryByTestId("status-issues")).toBeNull();
  });

  it("Active has no radio of its own: none is checked, and a chip shows it", () => {
    applyInstance({ status: "active" });
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={vi.fn()} />);
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
    expect(screen.getByTestId("remove-chip-status")).toBeTruthy();
    expect(screen.getByTestId("filters-active-count")).toHaveTextContent("1");
  });

  it("does not query on keystrokes; Enter applies once and resets to page 1", async () => {
    const reload = vi.fn();
    render(<InstanceFilterPanel caps={CAPS_72} total={7} reload={reload} />);
    expect(screen.getByTestId("filters-result-count")).toHaveTextContent("7 results");
    await openPanel();
    await userEvent.type(screen.getByTestId("filter-businessKey"), "123456");
    expect(reload).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(getFilterSession("instances", emptyInstanceFilters).applied.businessKey).toBe("123456");
    expect(screen.getByTestId("filters-active-count")).toHaveTextContent("1");
  });

  it("adds / removes variable rows and applies typed conditions", async () => {
    const reload = vi.fn();
    render(<InstanceFilterPanel caps={CAPS_72} total={0} reload={reload} />);
    await openPanel();
    await userEvent.click(screen.getByTestId("add-variable"));
    await userEvent.click(screen.getByTestId("add-variable"));
    expect(screen.getAllByTestId("variable-filter-row")).toHaveLength(2);
    await userEvent.click(screen.getAllByTestId("variable-remove")[1] as HTMLElement);
    const row = screen.getByTestId("variable-filter-row");
    await userEvent.type(within(row).getByTestId("variable-name"), "companyId");
    await userEvent.selectOptions(within(row).getByTestId("variable-type"), "integer");
    await userEvent.type(within(row).getByTestId("variable-value"), "34");
    await userEvent.click(screen.getByTestId("filters-apply"));
    expect(getFilterSession("instances", emptyInstanceFilters).applied.variables).toMatchObject([
      { name: "companyId", type: "integer", value: "34", operator: "equals" },
    ]);
    expect(
      screen.getByTestId(
        "remove-chip-variables." +
          getFilterSession("instances", emptyInstanceFilters).applied.variables[0]?.id,
      ),
    ).toBeTruthy();
  });

  it("blocks Apply and explains an unsupported filter instead of dropping it", async () => {
    const reload = vi.fn();
    render(<InstanceFilterPanel caps={CAPS_67} total={0} reload={reload} />);
    await openPanel();
    await userEvent.click(screen.getByTestId("advanced-toggle"));
    await userEvent.type(screen.getByTestId("filter-processDefinitionName"), "Trans%");
    expect(screen.getByTestId("filter-issues")).toHaveTextContent(/7\.1\.0/);
    expect(screen.getByTestId("filters-apply")).toBeDisabled();
    await userEvent.keyboard("{Enter}");
    expect(reload).not.toHaveBeenCalled();
  });

  it("removing a chip clears that filter and re-queries; Reset clears all", async () => {
    const reload = vi.fn();
    render(<InstanceFilterPanel caps={CAPS_72} total={1} reload={reload} />);
    await openPanel();
    await userEvent.type(screen.getByTestId("filter-businessKey"), "BK");
    await userEvent.type(screen.getByTestId("filter-processInstanceId"), "pi-1{Enter}");
    expect(screen.getByTestId("filters-active-count")).toHaveTextContent("2");
    await userEvent.click(screen.getByTestId("remove-chip-businessKey"));
    expect(reload).toHaveBeenCalledTimes(2);
    expect(getFilterSession("instances", emptyInstanceFilters).applied).toMatchObject({
      businessKey: "",
      processInstanceId: "pi-1",
    });
    await userEvent.click(screen.getByTestId("filters-reset"));
    expect(getFilterSession("instances", emptyInstanceFilters).applied).toEqual(
      emptyInstanceFilters(),
    );
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it("says the engine version is being checked, and unknown only after a failed check", async () => {
    const pending = capabilitiesFor(null);
    const { rerender } = render(<InstanceFilterPanel caps={pending} total={0} reload={vi.fn()} />);
    await openPanel();
    expect(screen.getByText(/Checking the engine version/)).toBeTruthy();
    expect(screen.queryByText(/version unknown/)).toBeNull();
    rerender(
      <InstanceFilterPanel
        caps={{ ...pending, detectionError: "HTTP 503" }}
        total={0}
        reload={vi.fn()}
      />,
    );
    expect(screen.getByText(/version unknown/)).toBeTruthy();
  });

  it("End date is disabled with a hint for running instances", async () => {
    render(<InstanceFilterPanel caps={CAPS_72} total={0} reload={vi.fn()} />);
    await openPanel();
    await userEvent.click(screen.getByTestId("advanced-toggle"));
    expect(screen.getByTestId("inst-f-ended-from")).toBeDisabled();
    await userEvent.selectOptions(screen.getByTestId("filter-status"), "completed");
    expect(screen.getByTestId("inst-f-ended-from")).not.toBeDisabled();
  });
});

describe("<TaskFilterPanel>", () => {
  it("status control: Unassigned blocks Completed and All, not Open", async () => {
    const reload = vi.fn();
    render(
      <TaskFilterPanel
        caps={CAPS_72}
        total={3}
        reload={reload}
        assigneeMode="unassigned"
        username="rest-admin"
      />,
    );
    expect(screen.getByRole("radio", { checked: true })).toHaveTextContent("Open");
    await userEvent.click(screen.getByTestId("status-switch-completed"));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByTestId("status-issues")).toHaveTextContent(/Unassigned/i);
    expect(screen.getByTestId("status-switch-all")).toHaveAttribute("aria-disabled", "true");
  });

  it("status control: leads out of an Unassigned + Completed error screen", async () => {
    const reload = vi.fn();
    const completed = { ...emptyTaskFilters(), status: "completed" as const };
    updateFilterSession<TaskFilters>("tasks", emptyTaskFilters, (s) => ({
      ...s,
      applied: completed,
      draft: completed,
    }));
    render(
      <TaskFilterPanel
        caps={CAPS_72}
        total={null}
        reload={reload}
        assigneeMode="unassigned"
        username="u"
      />,
    );
    await userEvent.click(screen.getByTestId("status-switch-open"));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(getFilterSession("tasks", emptyTaskFilters).applied.status).toBe("open");
  });

  it("a value the new status does not support stays editable until it is cleared", async () => {
    render(
      <TaskFilterPanel caps={CAPS_72} total={0} reload={vi.fn()} assigneeMode="all" username="u" />,
    );
    await openPanel();
    await userEvent.click(screen.getByTestId("advanced-toggle"));
    const field = screen.getByTestId("filter-candidateUser");
    await userEvent.type(field, "kermit");
    await userEvent.selectOptions(screen.getByTestId("filter-status"), "completed");
    expect(field).toBeEnabled();
    expect(field).toHaveAttribute("aria-invalid", "true");
    const hint = document.getElementById(field.getAttribute("aria-describedby") as string);
    expect(hint?.textContent).toBeTruthy();
    expect(screen.getByTestId("filters-apply")).toBeDisabled();

    await userEvent.clear(field);
    expect(screen.getByTestId("filters-apply")).toBeEnabled();
    expect(field).toHaveFocus();
    expect(field).toBeEnabled();
    expect(hint).toBeInTheDocument();
    await userEvent.tab();
    expect(field).toBeDisabled();
  });

  it("Task ID is disabled with the reason on 6.7 for open tasks, enabled for history", async () => {
    render(
      <TaskFilterPanel caps={CAPS_67} total={0} reload={vi.fn()} assigneeMode="all" username="u" />,
    );
    await openPanel();
    expect(screen.getByTestId("filter-taskId")).toBeDisabled();
    expect(screen.getByText(/requires Flowable 7\.0\.1/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByTestId("filter-status"), "all");
    expect(screen.getByTestId("filter-taskId")).not.toBeDisabled();
  });

  it("offers the Task scope for variable conditions and applies them", async () => {
    const reload = vi.fn();
    render(
      <TaskFilterPanel caps={CAPS_72} total={0} reload={reload} assigneeMode="all" username="u" />,
    );
    await openPanel();
    await userEvent.click(screen.getByTestId("add-variable"));
    const row = screen.getByTestId("variable-filter-row");
    await userEvent.selectOptions(within(row).getByTestId("variable-scope"), "task");
    await userEvent.type(within(row).getByTestId("variable-name"), "decision");
    await userEvent.type(within(row).getByTestId("variable-value"), "ok{Enter}");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(getFilterSession("tasks", emptyTaskFilters).applied.variables[0]).toMatchObject({
      scope: "task",
      name: "decision",
      value: "ok",
    });
  });
});
