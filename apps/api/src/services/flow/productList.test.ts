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

describe("PRODUCT_LIST node", () => {
  it("is registered with a commerce-bot label", () => {
    expect(nodeRegistry.PRODUCT_LIST).toBeDefined();
    expect(nodeRegistry.PRODUCT_LIST.type).toBe("PRODUCT_LIST");
    expect(nodeRegistry.PRODUCT_LIST.label.toLowerCase()).toContain("product list");
  });

  it("throws when catalogId is missing (before any send)", async () => {
    const node: FlowNode = { id: "n1", type: "PRODUCT_LIST", config: {} };
    await expect(nodeRegistry.PRODUCT_LIST.run(node, ctx)).rejects.toThrow(
      /catalogId/,
    );
  });
});
