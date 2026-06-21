import { describe, expect, it } from "vitest";
import { nodeRegistry } from "./nodes";
import type { FlowExecutionContext, FlowNode } from "./types";

const ctx: FlowExecutionContext = {
  tenantId: "t1",
  flowId: "f0",
  runId: "r1",
  contactId: "c1",
  conversationId: null,
  vars: {},
};

describe("LINK_BOT node", () => {
  it("emits linkToFlowId and completes the run", async () => {
    const node: FlowNode = {
      id: "n1",
      type: "LINK_BOT",
      config: { flowId: "target-bot" },
    };
    const result = await nodeRegistry.LINK_BOT.run(node, ctx);
    expect(result.linkToFlowId).toBe("target-bot");
    expect(result.status).toBe("COMPLETED");
    expect(result.nextNodeId).toBeNull();
  });

  it("throws when flowId is missing", async () => {
    const node: FlowNode = { id: "n1", type: "LINK_BOT", config: {} };
    await expect(nodeRegistry.LINK_BOT.run(node, ctx)).rejects.toThrow(/flowId/);
  });
});
