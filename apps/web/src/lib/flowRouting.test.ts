import { describe, expect, it } from "vitest";
import {
  removeNodeRoutingReferences,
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
});
