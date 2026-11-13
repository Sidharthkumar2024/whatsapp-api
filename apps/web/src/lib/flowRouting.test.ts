import { describe, expect, it } from "vitest";
import {
  removeNodeRoutingReferences,
  switchBranchHandle,
  switchNextHandle,
  syncNodeRoutingFromEdges,
  type FlowRoutingEdge,
  type FlowRoutingNode,
} from "./flowRouting";

interface TestNode extends FlowRoutingNode {
  type: string;
}

describe("syncNodeRoutingFromEdges", () => {
  it("sets linear next pointers from visible canvas edges", () => {
    const nodes: TestNode[] = [
      { id: "start", type: "START" },
      { id: "reply", type: "MESSAGE" },
      { id: "done", type: "END" },
    ];
    const edges: FlowRoutingEdge[] = [
      { from: "start", to: "reply" },
      { from: "reply", to: "done" },
    ];

    expect(syncNodeRoutingFromEdges(nodes, edges)).toEqual([
      { id: "start", type: "START", next: "reply" },
      { id: "reply", type: "MESSAGE", next: "done" },
      { id: "done", type: "END" },
    ]);
  });

  it("removes stale next pointers when an edge is deleted", () => {
    const nodes: TestNode[] = [
      { id: "start", type: "START", next: "reply" },
      { id: "reply", type: "MESSAGE", next: "done" },
      { id: "done", type: "END" },
    ];
    const edges: FlowRoutingEdge[] = [{ from: "start", to: "reply" }];

    expect(syncNodeRoutingFromEdges(nodes, edges)).toEqual([
      { id: "start", type: "START", next: "reply" },
      { id: "reply", type: "MESSAGE" },
      { id: "done", type: "END" },
    ]);
  });

  it("ignores edges pointing at deleted or missing nodes", () => {
    const nodes: TestNode[] = [
      { id: "start", type: "START", next: "missing" },
      { id: "done", type: "END" },
    ];
    const edges: FlowRoutingEdge[] = [{ from: "start", to: "missing" }];

    expect(syncNodeRoutingFromEdges(nodes, edges)).toEqual([
      { id: "start", type: "START" },
      { id: "done", type: "END" },
    ]);
  });

  it("preserves valid branch maps and prunes broken branch targets", () => {
    const nodes: TestNode[] = [
      {
        id: "condition",
        type: "CONDITION",
        branches: { yes: "reply", no: "missing" },
      },
      { id: "reply", type: "MESSAGE" },
    ];

    expect(syncNodeRoutingFromEdges(nodes, [])).toEqual([
      {
        id: "condition",
        type: "CONDITION",
        branches: { yes: "reply" },
      },
      { id: "reply", type: "MESSAGE" },
    ]);
  });

  it("round-trips only explicit switch routes and the existing fallback", () => {
    const nodes: TestNode[] = [
      { id: "switch", type: "SWITCH", config: { field: "triggerText", branches: { ignored: "reply" } }, next: "legacy", branches: { sales: "reply" } },
      { id: "reply", type: "MESSAGE" },
      { id: "legacy", type: "END" },
    ];
    const edges: FlowRoutingEdge[] = [
      { from: "switch", to: "legacy", label: switchNextHandle },
      { from: "switch", to: "reply", label: switchBranchHandle("sales") },
      { from: "switch", to: "legacy", label: switchBranchHandle("default") },
      { from: "switch", to: "reply", label: switchBranchHandle("ignored") },
      { from: "switch", to: "reply" },
    ];
    expect(syncNodeRoutingFromEdges(nodes, edges)[0]).toEqual({
      id: "switch", type: "SWITCH", config: { field: "triggerText" }, next: "legacy", branches: { sales: "reply", default: "legacy" },
    });
    expect(syncNodeRoutingFromEdges(nodes, edges.slice(2))[0]).toEqual({
      id: "switch", type: "SWITCH", config: { field: "triggerText" }, branches: { default: "legacy" },
    });
  });
});

describe("removeNodeRoutingReferences", () => {
  it("removes deleted nodes and clears references to them", () => {
    const nodes: TestNode[] = [
      { id: "start", type: "START", next: "reply" },
      { id: "reply", type: "MESSAGE", next: "done" },
      { id: "branch", type: "CONDITION", branches: { yes: "reply", no: "done" } },
      { id: "done", type: "END" },
    ];

    expect(removeNodeRoutingReferences(nodes, "reply")).toEqual([
      { id: "start", type: "START" },
      { id: "branch", type: "CONDITION", branches: { no: "done" } },
      { id: "done", type: "END" },
    ]);
  });

  it("clears deleted timeout, jump, and condition targets while keeping other routes", () => {
    const retainedRule = { path: "triggerText", op: "contains", value: "book", goto: "done" };
    const nodes: TestNode[] = [
      { id: "wait", type: "WAIT_FOR_REPLY", next: "done", config: { timeoutSeconds: 60, timeoutNodeId: "expired" } },
      { id: "check", type: "CONDITION", config: { rules: [{ ...retainedRule, goto: "other" }, retainedRule], default: "expired" } },
      { id: "jump", type: "GO_TO_STEP", config: { targetNodeId: "other" } },
      { id: "expired", type: "MESSAGE" },
      { id: "other", type: "MESSAGE" },
      { id: "done", type: "END" },
    ];

    expect(removeNodeRoutingReferences(nodes, new Set(["expired", "other"]))).toEqual([
      { id: "wait", type: "WAIT_FOR_REPLY", next: "done", config: { timeoutSeconds: 60, timeoutNodeId: "" } },
      { id: "check", type: "CONDITION", config: { rules: [retainedRule], default: "" } },
      { id: "jump", type: "GO_TO_STEP", config: { targetNodeId: "" } },
      { id: "done", type: "END" },
    ]);
  });
});
