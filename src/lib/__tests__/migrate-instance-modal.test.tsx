// SPDX-License-Identifier: Apache-2.0

/**
 * Unit suite for the migrate-instance modal: pure helpers (BPMN flow-node
 * parsing, default mapping, unmapped check, migration document) and the
 * modal flow (target preselect, mapping gate, submit, in-modal error).
 */

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  FlowableError,
  type FlowableExecution,
  type FlowablePage,
  type FlowableProcessDefinition,
  type FlowableProcessInstance,
} from "../../api";
import {
  buildMigrationDocument,
  currentActivityIds,
  defaultMapping,
  MigrateInstanceModal,
  parseFlowNodes,
  unmappedActivities,
} from "../migrate-instance-modal";

const xml = (taskId: string) => `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" targetNamespace="t">
  <process id="loanApproval" name="Loan">
    <startEvent id="start" />
    <sequenceFlow id="f1" sourceRef="start" targetRef="${taskId}" />
    <userTask id="${taskId}" name="Approve" />
    <subProcess id="sub"><serviceTask id="inner" /></subProcess>
    <exclusiveGateway id="gw" />
    <endEvent id="end" />
  </process>
  <bpmndi:BPMNDiagram id="d"><bpmndi:BPMNPlane id="pl" bpmnElement="loanApproval" /></bpmndi:BPMNDiagram>
</definitions>`;

describe("migrate-instance helpers", () => {
  it("parseFlowNodes keeps tasks, events, gateways, sub-processes; drops flows and DI", () => {
    const ids = parseFlowNodes(xml("approveTask")).map((n) => n.id);
    expect(ids).toEqual(["start", "approveTask", "sub", "inner", "gw", "end"]);
    expect(parseFlowNodes(xml("approveTask"))[1]).toEqual({
      id: "approveTask",
      name: "Approve",
      type: "userTask",
    });
  });

  it("parseFlowNodes returns [] for unparsable XML", () => {
    expect(parseFlowNodes("<not-xml")).toEqual([]);
  });

  it("currentActivityIds keeps leaf executions only, de-duplicated", () => {
    const ex = (id: string, activityId: string | null, parentId: string | null = "pi") =>
      ({ id, activityId, parentId }) as FlowableExecution;
    const executions = [
      ex("pi", null, null), // process-instance root
      ex("e-sub", "sub", "pi"), // sub-process scope with an active child
      ex("e-inner", "inner", "e-sub"),
      ex("e-mi1", "approveTask"), // multi-instance children: same activity
      ex("e-mi2", "approveTask"),
      ex("e-idle", null), // concurrent root without activity
    ];
    expect(currentActivityIds(executions, null)).toEqual(["inner", "approveTask"]);
  });

  it("currentActivityIds drops waiting boundary events when the source model is known", () => {
    const nodes = [
      { id: "approveTask", type: "userTask" },
      { id: "timeout", type: "boundaryEvent" },
    ];
    const executions = [
      { id: "e1", activityId: "approveTask", parentId: "pi" },
      { id: "e2", activityId: "timeout", parentId: "pi" },
    ] as FlowableExecution[];
    expect(currentActivityIds(executions, nodes)).toEqual(["approveTask"]);
    // Unknown model: keep everything, the engine decides.
    expect(currentActivityIds(executions, null)).toEqual(["approveTask", "timeout"]);
  });

  it("defaultMapping keeps the same id when the target has it, else empty", () => {
    const nodes = parseFlowNodes(xml("approveTask"));
    expect(defaultMapping(["approveTask", "gone"], nodes)).toEqual({
      approveTask: "approveTask",
      gone: "",
    });
    // Target unknown: assume same id (engine decides).
    expect(defaultMapping(["gone"], null)).toEqual({ gone: "gone" });
  });

  it("unmappedActivities lists ids without a valid target; empty when target unknown", () => {
    const nodes = parseFlowNodes(xml("approveTask"));
    expect(
      unmappedActivities(["approveTask", "gone"], nodes, { approveTask: "approveTask", gone: "" }),
    ).toEqual(["gone"]);
    expect(unmappedActivities(["gone"], nodes, { gone: "end" })).toEqual([]);
    expect(unmappedActivities(["gone"], null, {})).toEqual([]);
  });

  it("buildMigrationDocument only sends mappings for changed ids", () => {
    expect(buildMigrationDocument("def:2", { a: "a" })).toEqual({ toProcessDefinitionId: "def:2" });
    expect(buildMigrationDocument("def:2", { a: "a", b: "c" })).toEqual({
      toProcessDefinitionId: "def:2",
      activityMappings: [{ fromActivityId: "b", toActivityId: "c" }],
    });
  });
});

const def = (version: number): FlowableProcessDefinition => ({
  id: `loanApproval:${version}:x`,
  key: "loanApproval",
  name: "Loan",
  version,
  deploymentId: `dep-${version}`,
});

const INSTANCE: FlowableProcessInstance = {
  id: "pi-1",
  processDefinitionId: "loanApproval:1:x",
  processDefinitionKey: "loanApproval",
  startTime: "2026-05-26T10:00:00.000Z",
};

const page = <T,>(data: T[]): FlowablePage<T> => ({
  data,
  total: data.length,
  start: 0,
  size: 100,
  sort: "id",
  order: "asc",
});

type Mutable = Record<string, unknown>;
const KEYS = [
  "listProcessDefinitions",
  "listExecutions",
  "getProcessDefinitionResource",
  "migrateProcessInstance",
] as const;

describe("<MigrateInstanceModal>", () => {
  const real: Mutable = {};
  let spies: Record<(typeof KEYS)[number], ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    spies = {} as typeof spies;
    for (const k of KEYS) {
      real[k] = (api as unknown as Mutable)[k];
      spies[k] = vi.fn();
      (api as unknown as Mutable)[k] = spies[k];
    }
    spies.listProcessDefinitions.mockResolvedValue(page([def(3), def(2), def(1)]));
    spies.listExecutions.mockResolvedValue(
      page([
        { id: "pi-1", activityId: null, parentId: null },
        { id: "e1", activityId: "approveTask", parentId: "pi-1" },
      ]),
    );
    spies.getProcessDefinitionResource.mockResolvedValue(xml("approveTask"));
    spies.migrateProcessInstance.mockResolvedValue(undefined);
  });

  afterEach(() => {
    for (const k of KEYS) (api as unknown as Mutable)[k] = real[k];
    cleanup();
  });

  it("renders nothing when closed", () => {
    render(<MigrateInstanceModal instance={null} onClose={vi.fn()} onMigrated={vi.fn()} />);
    expect(screen.queryByTestId("migrate-instance-modal")).toBeNull();
  });

  it("preselects the newest other version and migrates without mappings when ids match", async () => {
    const onMigrated = vi.fn();
    const onClose = vi.fn();
    render(<MigrateInstanceModal instance={INSTANCE} onClose={onClose} onMigrated={onMigrated} />);
    const select = await screen.findByTestId("migrate-target");
    await waitFor(() => expect(select).toHaveValue("loanApproval:3:x"));
    // Current version is not offered as a target.
    expect(screen.queryByRole("option", { name: /^v1/ })).toBeNull();
    expect(spies.listProcessDefinitions).toHaveBeenCalledWith({
      key: "loanApproval",
      sort: "version",
      order: "desc",
      size: 100,
    });
    // Current activities come from the runtime executions, shown with the
    // name from the current definition's model.
    expect(spies.listExecutions).toHaveBeenCalledWith({ processInstanceId: "pi-1", size: 500 });
    expect(spies.getProcessDefinitionResource).toHaveBeenCalledWith("loanApproval:1:x");
    const row = await screen.findByTestId("migrate-mapping-row-approveTask");
    expect(row).toHaveTextContent("Approve");
    expect(screen.getAllByTestId(/^migrate-mapping-row-/)).toHaveLength(1);
    const submit = screen.getByTestId("migrate-instance-submit");
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(spies.migrateProcessInstance).toHaveBeenCalledWith("pi-1", {
        toProcessDefinitionId: "loanApproval:3:x",
      }),
    );
    await waitFor(() => expect(onMigrated).toHaveBeenCalledWith(def(3)));
    expect(onClose).toHaveBeenCalled();
  });

  it("blocks Migrate until a missing activity is mapped, then sends the mapping", async () => {
    spies.getProcessDefinitionResource.mockResolvedValue(xml("reviewTask"));
    render(<MigrateInstanceModal instance={INSTANCE} onClose={vi.fn()} onMigrated={vi.fn()} />);
    expect(await screen.findByTestId("migrate-unmapped")).toHaveTextContent("approveTask");
    const submit = screen.getByTestId("migrate-instance-submit");
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByTestId("migrate-mapping-approveTask"), {
      target: { value: "reviewTask" },
    });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(screen.queryByTestId("migrate-unmapped")).toBeNull();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(spies.migrateProcessInstance).toHaveBeenCalledWith("pi-1", {
        toProcessDefinitionId: "loanApproval:3:x",
        activityMappings: [{ fromActivityId: "approveTask", toActivityId: "reviewTask" }],
      }),
    );
  });

  it("keeps the modal open with an ErrorBox when the engine rejects the migration", async () => {
    spies.migrateProcessInstance.mockRejectedValue(new FlowableError("Migration failed", 400));
    const onMigrated = vi.fn();
    render(<MigrateInstanceModal instance={INSTANCE} onClose={vi.fn()} onMigrated={onMigrated} />);
    const submit = await screen.findByTestId("migrate-instance-submit");
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    expect(await screen.findByTestId("error-box")).toHaveTextContent("Migration failed");
    expect(screen.getByTestId("migrate-instance-modal")).toBeInTheDocument();
    expect(onMigrated).not.toHaveBeenCalled();
  });

  it("never preselects a downgrade: on the newest version the operator must choose", async () => {
    render(
      <MigrateInstanceModal
        instance={{ ...INSTANCE, processDefinitionId: "loanApproval:3:x" }}
        onClose={vi.fn()}
        onMigrated={vi.fn()}
      />,
    );
    const select = await screen.findByTestId("migrate-target");
    await waitFor(() => expect(spies.listExecutions).toHaveBeenCalled());
    expect(select).toHaveValue("");
    expect(screen.getByTestId("migrate-instance-submit")).toBeDisabled();
  });

  it("refuses to validate when the executions page is truncated", async () => {
    spies.listExecutions.mockResolvedValue({
      ...page([{ id: "e1", activityId: "approveTask", parentId: "pi-1" }]),
      total: 900,
    });
    render(<MigrateInstanceModal instance={INSTANCE} onClose={vi.fn()} onMigrated={vi.fn()} />);
    expect(await screen.findByTestId("error-box")).toHaveTextContent("900 executions");
    expect(screen.getByTestId("migrate-instance-submit")).toBeDisabled();
  });

  it("explains when there is no other version", async () => {
    spies.listProcessDefinitions.mockResolvedValue(page([def(1)]));
    render(<MigrateInstanceModal instance={INSTANCE} onClose={vi.fn()} onMigrated={vi.fn()} />);
    expect(await screen.findByTestId("migrate-no-versions")).toBeInTheDocument();
    expect(screen.getByTestId("migrate-instance-submit")).toBeDisabled();
  });
});
