import { describe, expect, it } from "vitest";
import {
  buildKeywordBotNodes,
  extractReplyPreview,
  normalizeKeywords,
  summarizeBot,
  type ChatbotFlowRow,
} from "./chatbotCore";

describe("buildKeywordBotNodes", () => {
  it("builds a START → MESSAGE → END graph carrying the reply text", () => {
    const g = buildKeywordBotNodes("Hello there");
    expect(g.nodes).toHaveLength(3);
    const types = (g.nodes as Array<{ type: string }>).map((n) => n.type);
    expect(types).toEqual(["START", "MESSAGE", "END"]);
    const msg = g.nodes[1] as { config: { text: string } };
    expect(msg.config.text).toBe("Hello there");
    expect(g.edges).toEqual([
      { from: "start", to: "reply" },
      { from: "reply", to: "end" },
    ]);
  });
});

describe("normalizeKeywords", () => {
  it("splits on commas/newlines, trims, lowercases, dedupes", () => {
    expect(normalizeKeywords("Price, price\npricing , PRICE")).toEqual(["price", "pricing"]);
  });
  it("accepts an array too", () => {
    expect(normalizeKeywords(["Hi", "hi", "Hello"])).toEqual(["hi", "hello"]);
  });
  it("returns [] for junk", () => {
    expect(normalizeKeywords(null)).toEqual([]);
    expect(normalizeKeywords("  , ,\n")).toEqual([]);
  });
});

describe("extractReplyPreview", () => {
  it("returns the first MESSAGE node's text", () => {
    const nodes = JSON.stringify(buildKeywordBotNodes("Welcome!").nodes);
    expect(extractReplyPreview(nodes)).toBe("Welcome!");
  });
  it("returns null when there's no message / bad JSON", () => {
    expect(extractReplyPreview("not json")).toBeNull();
    expect(extractReplyPreview(JSON.stringify([{ type: "START", config: {} }]))).toBeNull();
  });
});

describe("summarizeBot", () => {
  const base: ChatbotFlowRow = {
    id: "b1",
    name: "Greeter",
    isActive: true,
    isPublished: false,
    trigger: "keyword",
    triggerKeywords: ["hi"],
    aiIntentEnabled: false,
    fallbackMessage: "Sorry, didn't get that.",
    nodes: JSON.stringify(buildKeywordBotNodes("Hi!").nodes),
    updatedAt: new Date("2026-06-28T00:00:00Z"),
  };

  it("projects the simple-bot view and flags a 3-node bot as simple", () => {
    const s = summarizeBot(base);
    expect(s).toMatchObject({
      id: "b1",
      name: "Greeter",
      isActive: true,
      trigger: "keyword",
      triggerKeywords: ["hi"],
      replyPreview: "Hi!",
      nodeCount: 3,
      isSimple: true,
    });
    expect(s.updatedAt).toBe("2026-06-28T00:00:00.000Z");
  });

  it("flags a multi-node (visually-edited) flow as not simple", () => {
    const big = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, type: "MESSAGE", config: {} }));
    const s = summarizeBot({ ...base, nodes: JSON.stringify(big) });
    expect(s.nodeCount).toBe(6);
    expect(s.isSimple).toBe(false);
  });
});
