// SPDX-License-Identifier: Apache-2.0

/**
 * Unit suite for <InstanceJobsPanel>: four-namespace fan-out with
 * processInstanceId, 404 → [] per namespace, merge order, four-state
 * contract, kind-aware row actions.
 */

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, FlowableError, type FlowableJob, type FlowablePage } from "../../api";
import { fetchInstanceJobs, InstanceJobsPanel } from "../InstanceJobsPanel";

type Mutable = Record<string, unknown>;
const KEYS = [
  "listJobs",
  "listTimerJobs",
  "listSuspendedJobs",
  "listDeadLetterJobs",
  "executeJob",
  "executeTimerJob",
  "moveDeadLetterJob",
] as const;

const page = (data: FlowableJob[]): FlowablePage<FlowableJob> => ({
  data,
  total: data.length,
  start: 0,
  size: 100,
  sort: "id",
  order: "asc",
});

const job = (id: string, extra: Partial<FlowableJob> = {}): FlowableJob => ({
  id,
  processInstanceId: "pi-1",
  retries: 3,
  ...extra,
});

describe("InstanceJobsPanel", () => {
  const real: Mutable = {};
  let spies: Record<(typeof KEYS)[number], ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    spies = {} as typeof spies;
    for (const k of KEYS) {
      real[k] = (api as unknown as Mutable)[k];
      spies[k] = vi.fn().mockResolvedValue(page([]));
      (api as unknown as Mutable)[k] = spies[k];
    }
  });

  afterEach(() => {
    for (const k of KEYS) (api as unknown as Mutable)[k] = real[k];
    cleanup();
  });

  describe("fetchInstanceJobs", () => {
    it("queries all four namespaces with processInstanceId", async () => {
      await fetchInstanceJobs("pi-1");
      for (const k of [
        "listJobs",
        "listTimerJobs",
        "listSuspendedJobs",
        "listDeadLetterJobs",
      ] as const)
        expect(spies[k]).toHaveBeenCalledWith({ processInstanceId: "pi-1", size: 100 });
    });

    it("tags each job with its kind, dead-letter first", async () => {
      spies.listJobs.mockResolvedValue(page([job("e1")]));
      spies.listTimerJobs.mockResolvedValue(page([job("t1")]));
      spies.listSuspendedJobs.mockResolvedValue(page([job("s1")]));
      spies.listDeadLetterJobs.mockResolvedValue(page([job("d1", { retries: 0 })]));
      const out = await fetchInstanceJobs("pi-1");
      expect(out.map((j) => `${j.kind}:${j.id}`)).toEqual([
        "deadletter:d1",
        "executable:e1",
        "timer:t1",
        "suspended:s1",
      ]);
    });

    it("treats a 404 from one namespace as empty", async () => {
      spies.listSuspendedJobs.mockRejectedValue(new FlowableError("Not found", 404));
      spies.listTimerJobs.mockResolvedValue(page([job("t1")]));
      const out = await fetchInstanceJobs("pi-1");
      expect(out).toHaveLength(1);
    });

    it("propagates non-404 errors", async () => {
      spies.listJobs.mockRejectedValue(new FlowableError("Boom", 500));
      await expect(fetchInstanceJobs("pi-1")).rejects.toThrow("Boom");
    });
  });

  it("renders the empty state when no namespace has jobs", async () => {
    render(<InstanceJobsPanel instanceId="pi-1" />);
    expect(await screen.findByText("No jobs for this instance.")).toBeInTheDocument();
  });

  it("renders <ErrorBox> on a non-404 engine error", async () => {
    spies.listTimerJobs.mockRejectedValue(new FlowableError("Server explosion", 500));
    render(<InstanceJobsPanel instanceId="pi-1" />);
    expect(await screen.findByTestId("error-box")).toBeInTheDocument();
  });

  it("renders one row per job with its kind", async () => {
    spies.listJobs.mockResolvedValue(page([job("e1")]));
    spies.listDeadLetterJobs.mockResolvedValue(
      page([job("d1", { retries: 0, exceptionMessage: "NPE in service task" })]),
    );
    render(<InstanceJobsPanel instanceId="pi-1" />);
    const dl = await screen.findByTestId("instance-job-row-d1");
    expect(dl).toHaveAttribute("data-job-kind", "deadletter");
    expect(screen.getByTestId("instance-job-row-e1")).toHaveAttribute(
      "data-job-kind",
      "executable",
    );
    expect(screen.getByText("NPE in service task")).toBeInTheDocument();
  });

  it("Move to executable on a dead-letter row calls moveDeadLetterJob and reloads", async () => {
    spies.listDeadLetterJobs.mockResolvedValue(page([job("d1", { retries: 0 })]));
    spies.moveDeadLetterJob.mockResolvedValue(job("d1"));
    render(<InstanceJobsPanel instanceId="pi-1" />);
    await screen.findByTestId("instance-job-row-d1");
    fireEvent.click(screen.getByTestId("row-action-trigger"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move to executable" }));
    await waitFor(() => expect(spies.moveDeadLetterJob).toHaveBeenCalledWith("d1"));
    await waitFor(() => expect(spies.listDeadLetterJobs).toHaveBeenCalledTimes(2));
  });

  it("Execute now on a timer row uses the timer namespace", async () => {
    spies.listTimerJobs.mockResolvedValue(page([job("t1")]));
    spies.executeTimerJob.mockResolvedValue(undefined);
    render(<InstanceJobsPanel instanceId="pi-1" />);
    await screen.findByTestId("instance-job-row-t1");
    fireEvent.click(screen.getByTestId("row-action-trigger"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Execute now" }));
    await waitFor(() => expect(spies.executeTimerJob).toHaveBeenCalledWith("t1"));
    expect(spies.executeJob).not.toHaveBeenCalled();
  });

  it("suspended rows have no actions", async () => {
    spies.listSuspendedJobs.mockResolvedValue(page([job("s1")]));
    render(<InstanceJobsPanel instanceId="pi-1" />);
    await screen.findByTestId("instance-job-row-s1");
    expect(screen.queryByTestId("row-action-trigger")).toBeNull();
  });
});
