import { describe, expect, it } from "vitest";
import { listNodeTypes, nodeRegistry } from "./nodes";
import type { FlowExecutionContext, FlowNode } from "./types";

const ctx: FlowExecutionContext = { tenantId: "t1", flowId: "f1", runId: "r1", contactId: "c1", conversationId: null, vars: {} };
const node = (type: string, config: Record<string, unknown>): FlowNode => ({ id: "n1", type, config });

describe("new messaging steps", () => {
  it("are registered with palette categories", () => {
    const types = new Map(listNodeTypes().map((t) => [t.type, t.category]));
    for (const type of ["AUDIO", "STICKER", "LOCATION", "CONTACT_CARD"]) expect(types.get(type)).toBe("Messages");
    for (const type of ["GO_TO_STEP", "AB_SPLIT", "RANDOMIZER", "BUSINESS_HOURS_CHECK"]) expect(types.get(type)).toBe("Logic");
    expect(types.get("MOVE_DEAL_STAGE")).toBe("Sales");
    expect(types.get("AI_SUMMARIZE")).toBe("AI");
  });

  it("validate their config before any send", async () => {
    await expect(nodeRegistry.STICKER.run(node("STICKER", {}), ctx)).rejects.toThrow(/mediaUrl/);
    await expect(nodeRegistry.AUDIO.run(node("AUDIO", {}), ctx)).rejects.toThrow(/mediaUrl/);
    await expect(nodeRegistry.LOCATION.run(node("LOCATION", { latitude: 120, longitude: 10 }), ctx)).rejects.toThrow(/latitude/);
    await expect(nodeRegistry.CONTACT_CARD.run(node("CONTACT_CARD", { contacts: [{ name: "", phone: "1" }] }), ctx))
      .rejects.toThrow(/at least one contact/);
  });
});
