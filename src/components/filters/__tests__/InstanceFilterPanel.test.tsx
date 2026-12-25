// SPDX-License-Identifier: Apache-2.0

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { capabilitiesFor } from "../../../lib/filters/engine-capabilities";
import { clearFilterSessions, getFilterSession } from "../../../lib/filters/filter-store";
import { emptyInstanceFilters, emptyTaskFilters } from "../../../lib/filters/query-builders";
import { InstanceFilterPanel } from "../InstanceFilterPanel";
import { TaskFilterPanel } from "../TaskFilterPanel";

const CAPS_72 = capabilitiesFor("7.2.0");
const CAPS_67 = capabilitiesFor("6.7.2");

beforeEach(() => clearFilterSessions());
afterEach(() => cleanup());

const openPanel = async () => {
  await userEvent.click(screen.getByTestId("filters-toggle"));
};

describe("<InstanceFilterPanel>", () => {
  it("shows the default status without opening the panel; clicking it opens the filters", async () => {
    render(<InstanceFilterPanel caps={CAPS_72} total={3} reload={vi.fn()} />);
    const chip = screen.getByTestId("status-default-chip");
    expect(chip).toHaveTextContent("Status:Running");
    expect(chip).toHaveAttribute("title", expect.stringContaining("suspended"));
    // not counted as an active filter
    expect(screen.queryByTestId("filters-active-count")).toBeNull();
    await userEvent.click(chip);
    expect(screen.getByTestId("filter-status")).toBeTruthy();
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
  it("shows the default Open status in the bar", async () => {
    render(
      <TaskFilterPanel
        caps={CAPS_72}
        total={3}
        reload={vi.fn()}
        assigneeMode="all"
        username="rest-admin"
      />,
    );
    expect(screen.getByTestId("status-default-chip")).toHaveTextContent("Status:Open");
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
