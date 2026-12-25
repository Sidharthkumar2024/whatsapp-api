import { describe, expect, it } from "vitest";
import { validateFlowDefinition, validateLiveTrigger } from "./flowValidation";

describe("what a chatbot needs before it goes live", () => {
  it("needs a word to listen for when it starts on keywords", () => {
    expect(() => validateLiveTrigger("keyword", [])).toThrow(/at least one keyword/);
    expect(() => validateLiveTrigger("keyword", ["hi"])).not.toThrow();
    expect(() => validateLiveTrigger("tag_added", [])).not.toThrow();
  });

  it("keeps a half-filled condition in a draft but not in a live chatbot", () => {
    const flow = { nodes: [
      { id: "start", type: "START", isEntry: true, config: {}, next: "check" },
      { id: "check", type: "CONDITION", config: { conditions: { mode: "all", groups: [{ mode: "all", rules: [{ field: "message", operator: "equals", value: "" }] }] } } },
    ] };
    expect(() => validateFlowDefinition(flow)).not.toThrow();
    expect(() => validateFlowDefinition(flow, true)).toThrow(/Complete all condition rows/);
  });

  it.each(["WEBHOOK", "API_CONTROLLED_MESSAGE"])("needs a full address on %s", (type) => {
    const flow = (url: string) => ({ nodes: [{ id: "start", type: "START", isEntry: true, config: {}, next: "call" }, { id: "call", type, config: { url } }] });
    expect(() => validateFlowDefinition(flow("https://"), true)).toThrow(/full https address/);
    expect(() => validateFlowDefinition(flow("https://"))).not.toThrow();
    expect(() => validateFlowDefinition(flow("https://example.com/hook"), true)).not.toThrow();
  });
});
