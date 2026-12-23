import { describe, expect, it } from "vitest";
import { listNodeTypes, nodeRegistry } from "./nodes";
import type { FlowExecutionContext, FlowNode } from "./types";

const ctx: FlowExecutionContext = { tenantId: "t1", flowId: "f1", runId: "r1", contactId: "c1", conversationId: null, vars: {} };
const node = (type: string, config: Record<string, unknown>): FlowNode => ({ id: "n1", type, config });

describe("new messaging steps", () => {
  it("are registered with palette categories", () => {
    const types = new Map(listNodeTypes().map((t) => [t.type, t.category]));
    for (const type of ["AUDIO", "STICKER", "LOCATION", "CONTACT_CARD"]) expect(types.get(type)).toBe("Media");
    for (const type of ["BUTTONS", "LIST", "ASK_QUESTION"]) expect(types.get(type)).toBe("Ask");
    for (const type of ["GO_TO_STEP", "AB_SPLIT", "RANDOMIZER", "BUSINESS_HOURS_CHECK"]) expect(types.get(type)).toBe("Logic");
    expect(types.get("MOVE_DEAL_STAGE")).toBe("Sell");
    expect(types.get("AI_SUMMARIZE")).toBe("AI");
  });

  it("validate their config before any send", async () => {
    await expect(nodeRegistry.STICKER.run(node("STICKER", {}), ctx)).rejects.toThrow(/mediaUrl/);
    await expect(nodeRegistry.AUDIO.run(node("AUDIO", {}), ctx)).rejects.toThrow(/mediaUrl/);
    await expect(nodeRegistry.LOCATION.run(node("LOCATION", { latitude: 120, longitude: 10 }), ctx)).rejects.toThrow(/latitude/);
    await expect(nodeRegistry.LOCATION.run(node("LOCATION", { latitude: "", longitude: null }), ctx)).rejects.toThrow(/latitude/);
    await expect(nodeRegistry.CONTACT_CARD.run(node("CONTACT_CARD", { contacts: [{ name: "", phone: "1" }] }), ctx))
      .rejects.toThrow(/at least one contact/);
  });
});

describe("HTTP request response mapping", () => {
  it("copies mapped fields and ignores unsafe names", async () => {
    const { mapResponseFields } = await import("./nodes");
    expect(mapResponseFields({ data: { status: "shipped", eta: 3 } }, [
      { path: "data.status", var: "orderStatus" },
      { path: "data.missing", var: "gone" },
      { path: "data.eta", var: "bad name" },
    ])).toEqual({ orderStatus: "shipped", gone: "" });
  });
});

describe("ask steps", () => {
  it("require a variable name and a question", async () => {
    await expect(nodeRegistry.ASK_QUESTION.run(node("ASK_QUESTION", { question: "Email?" }), ctx)).rejects.toThrow(/variable/);
    await expect(nodeRegistry.ASK_QUESTION.run(node("ASK_QUESTION", { saveAs: "email", retries: 9, question: "Email?" }), ctx)).rejects.toThrow(/Retries/);
    await expect(nodeRegistry.ASK_LOCATION.run(node("ASK_LOCATION", { saveAs: "x", timeoutSeconds: -1 }), ctx)).rejects.toThrow(/timeout/);
  });
});

describe("simulator with ask steps", () => {
  it("pauses at the question and shows numbered options", async () => {
    const { simulateFlow } = await import("./simulator");
    const nodes = [
      { id: "s", type: "START", isEntry: true, config: {}, next: "v" },
      { id: "v", type: "SET_VARIABLE", config: { name: "who", value: "Asha" }, next: "q" },
      { id: "q", type: "ASK_QUESTION", config: { question: "Hi {{who}}, which service?", answerType: "choice", options: ["Haircut", "Spa"], saveAs: "service" }, branches: { answered: "e" } },
      { id: "e", type: "END", config: {} },
    ];
    const preview = simulateFlow({ nodes: JSON.stringify(nodes), edges: null }, { triggerText: "hi" });
    expect(preview.status).toBe("PAUSED");
    expect(preview.steps.at(-1)?.detail).toBe("Asks: Hi Asha, which service?\n\n1. Haircut\n2. Spa");
  });
});

describe("preview of reply buttons with a linear next step", () => {
  it.each([false, undefined])("continues without pausing when waitForButtonReply is %s", async waitForButtonReply => {
    const { simulateFlow } = await import("./simulator");
    const nodes = [
      { id: "start", type: "START", config: {}, next: "menu" },
      { id: "menu", type: "BUTTONS", config: {
        body: "Choose a service", buttons: [{ id: "a", title: "Salon" }], waitForButtonReply,
      }, next: "followup" },
      { id: "followup", type: "MESSAGE", config: { text: "We are here to help." } },
    ];
    const result = simulateFlow({ nodes: JSON.stringify(nodes), edges: null }, {});
    expect(result.status).toBe("COMPLETED");
    expect(result.awaitingReply).toBeUndefined();
    expect(result.transcript).toEqual([
      { speaker: "bot", text: "Choose a service\n[Salon]" },
      { speaker: "bot", text: "We are here to help." },
    ]);
  });
});
