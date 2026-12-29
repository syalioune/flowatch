// SPDX-License-Identifier: Apache-2.0

/** Story 40.14 — radio pattern, blocked options and focus of the status control. */

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveStatusFocus } from "../../../lib/filters/status-focus";
import { StatusSwitch, type StatusSwitchProps } from "../StatusSwitch";

const OPTIONS = [
  { value: "running", label: "Running" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
];

/** Controlled like the real caller: a blocked option is not selected. */
function Harness({
  initial = "running",
  blocked = {},
  onSelect,
}: Partial<StatusSwitchProps> & { initial?: string }) {
  const [value, setValue] = React.useState(initial);
  return (
    <>
      <StatusSwitch
        idPrefix="x"
        value={value}
        options={OPTIONS}
        blocked={blocked}
        onSelect={(v) => {
          onSelect?.(v);
          if (!blocked[v]) setValue(v);
        }}
      />
      <button type="button">elsewhere</button>
    </>
  );
}

const radio = (name: string) => screen.getByRole("radio", { name });
const tabStops = () => screen.getAllByRole("radio").map((r) => r.tabIndex);

afterEach(() => {
  cleanup();
  leaveStatusFocus("/none");
});

describe("<StatusSwitch>", () => {
  it("is a labelled radiogroup with one tab stop on the checked radio", () => {
    render(<Harness initial="completed" />);
    expect(screen.getByRole("radiogroup", { name: "Status:" })).toBeTruthy();
    expect(screen.getByRole("radio", { checked: true })).toBe(radio("Completed"));
    expect(tabStops()).toEqual([-1, 0, -1]);
  });

  it("checks nothing for a status it does not offer; the first radio is the tab stop", () => {
    render(<Harness initial="active" />);
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
    expect(tabStops()).toEqual([0, -1, -1]);
  });

  it("arrows move the focus and select, and wrap both ways", async () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    await userEvent.tab();
    expect(radio("Running")).toHaveFocus();
    for (const [key, name] of [
      ["ArrowLeft", "All"],
      ["ArrowRight", "Running"],
      ["ArrowDown", "Completed"],
      ["ArrowUp", "Running"],
    ] as const) {
      await userEvent.keyboard(`{${key}}`);
      expect(radio(name)).toHaveFocus();
      expect(radio(name)).toBeChecked();
    }
    expect(onSelect.mock.calls.flat()).toEqual(["all", "running", "completed", "running"]);
  });

  it("leaves other keys, and arrows with a modifier, to the browser", async () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    await userEvent.tab();
    await userEvent.keyboard("{Home}x{Alt>}{ArrowLeft}{/Alt}");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("a blocked option takes the focus, not the selection, and arrows go on from it", async () => {
    const onSelect = vi.fn();
    const blocked = { completed: [{ field: "f", message: "no" }] };
    render(<Harness blocked={blocked} onSelect={onSelect} />);
    expect(radio("Completed")).toHaveAttribute("aria-disabled", "true");
    expect(radio("Completed")).toBeEnabled();
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}");
    expect(radio("Completed")).toHaveFocus();
    expect(radio("Running")).toBeChecked();
    await userEvent.keyboard(" ");
    expect(onSelect).toHaveBeenLastCalledWith("completed");
    expect(radio("Running")).toBeChecked();
    await userEvent.keyboard("{ArrowRight}");
    expect(radio("All")).toHaveFocus();
    expect(radio("All")).toBeChecked();
  });
});

describe("<StatusSwitch> focus after a reload", () => {
  const remount = (view: ReturnType<typeof render>, value: string) => {
    view.unmount();
    return render(<Harness initial={value} />);
  };

  it("a remounted control takes the focus back after a switch", async () => {
    const view = render(<Harness />);
    await userEvent.click(radio("Completed"));
    remount(view, "completed");
    expect(radio("Completed")).toHaveFocus();
  });

  it("so does a control hidden by Suspense and shown again", async () => {
    let suspend: (on: boolean) => void = () => {};
    const never = new Promise<void>(() => {});
    const Gate = () => {
      const [on, set] = React.useState(false);
      suspend = set;
      if (on) React.use(never);
      return null;
    };
    const tree = (
      <React.Suspense fallback="loading">
        <Harness />
        <Gate />
      </React.Suspense>
    );
    render(tree);
    await userEvent.click(radio("All"));
    await act(async () => suspend(true));
    expect(screen.getByText("loading")).toBeTruthy();
    // jsdom does no layout: do what a browser does to a hidden focused element.
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.body).toHaveFocus();
    await act(async () => suspend(false));
    expect(radio("All")).toHaveFocus();
  });

  it("does not take the focus without a switch, or from something used since", async () => {
    let view = render(<Harness />);
    view = remount(view, "running");
    expect(document.body).toHaveFocus();

    await userEvent.click(radio("Completed"));
    await userEvent.click(screen.getByRole("button", { name: "elsewhere" }));
    view = remount(view, "completed");
    expect(document.body).toHaveFocus();

    // A refused switch reloads nothing, so there is nothing to restore.
    view.unmount();
    view = render(<Harness blocked={{ all: [{ field: "f", message: "no" }] }} />);
    await userEvent.click(radio("All"));
    remount(view, "running");
    expect(document.body).toHaveFocus();
  });

  it("keeps the switch when only a trailing slash of the URL changes", async () => {
    window.history.replaceState(null, "", "/instances/");
    const view = render(<Harness />);
    await userEvent.click(radio("Completed"));
    leaveStatusFocus("/instances");
    remount(view, "completed");
    expect(radio("Completed")).toHaveFocus();
  });

  it("forgets the switch when the operator leaves the page", async () => {
    const view = render(<Harness />);
    await userEvent.click(radio("Completed"));
    leaveStatusFocus(window.location.pathname);
    leaveStatusFocus("/deployments");
    remount(view, "completed");
    expect(document.body).toHaveFocus();
  });
});
