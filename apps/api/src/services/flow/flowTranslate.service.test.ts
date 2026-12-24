import { beforeEach, describe, expect, it, vi } from "vitest";
const llm = vi.hoisted(() => vi.fn());
vi.mock("../ai.service", () => ({ runTenantLlmJson: llm }));
import { translateFlow } from "./flowTranslate.service";
import type { FlowNode } from "./types";

const nodes = (): FlowNode[] => [
  { id: "start", type: "START", isEntry: true, config: {}, next: "hello" },
  { id: "hello", type: "MESSAGE", config: { text: "Hi {{contact.name}}, see https://shop.example.test" }, next: "menu" },
  { id: "menu", type: "BUTTONS", config: { body: "Choose", waitForButtonReply: true, buttons: [{ id: "a", title: "Prices" }, { id: "b", title: "Timings" }] }, branches: { "button:a": "check", "button:b": "ai" } },
  { id: "check", type: "CONDITION", config: { conditions: { text: "Prices" } } },
  { id: "ai", type: "AI_RESPONSE", config: { prompt: "Secret instructions" } },
];
const run = (extra: Partial<Parameters<typeof translateFlow>[2]> = {}) =>
  translateFlow("t1", "hi", { nodes: nodes(), fallbackMessage: null, trigger: "keyword", triggerKeywords: ["hello"], ...extra });
const answer = (change: (text: string) => string) => llm.mockImplementation(async ({ prompt }) => ({ texts: JSON.parse(prompt).texts.map(change) }));

describe("chatbot translation", () => {
  beforeEach(() => { llm.mockReset(); });
  it("changes only the words customers read", async () => {
    answer((text) => `हि ${text}`);
    const result = await run();
    expect(result.nodes[1]).toEqual({ ...nodes()[1], config: { text: "हि Hi {{contact.name}}, see https://shop.example.test" } });
    expect(result.nodes[2].config.buttons).toEqual([{ id: "a", title: "हि Prices" }, { id: "b", title: "हि Timings" }]);
    expect(result.nodes[2].branches).toEqual(nodes()[2].branches);
    expect(result.nodes.slice(3)).toEqual(nodes().slice(3));
    expect(result.triggerKeywords).toEqual(["हि hello"]);
    expect(result).toMatchObject({ translated: 5, untranslated: [], review: ["check", "ai"] });
    expect(JSON.stringify(llm.mock.calls)).not.toContain("Secret instructions");
    expect(llm.mock.calls[0][0]).toMatchObject({ tenantId: "t1", feature: "chatbot_translation" });
  });
  it("keeps the original when a variable, link or length would break", async () => {
    answer((text) => text.startsWith("Hi") ? "नमस्ते {{name}}" : text === "Prices" ? "x".repeat(21) : "एक ही");
    const result = await run();
    expect(result.nodes[1].config).toEqual(nodes()[1].config);
    expect(result.nodes[2].config).toMatchObject({ body: "एक ही", buttons: [{ title: "Prices" }, { title: "एक ही" }] });
    expect(result.untranslated).toEqual(["hello", "menu"]);
  });
  it("never gives two buttons the same title", async () => {
    answer(() => "वही");
    expect((await run()).nodes[2].config.buttons).toEqual([{ id: "a", title: "वही" }, { id: "b", title: "Timings" }]);
  });
  it("refuses an incomplete answer and an empty chatbot", async () => {
    llm.mockResolvedValue({ texts: ["one"] });
    await expect(run()).rejects.toThrow("incomplete");
    llm.mockReset();
    await expect(run({ nodes: [nodes()[0]] })).rejects.toThrow("no messages");
    expect(llm).not.toHaveBeenCalled();
  });
  it("splits a long chatbot into several calls", async () => {
    answer((text) => text);
    const many = Array.from({ length: 90 }, (_, index): FlowNode => ({ id: `n${index}`, type: "MESSAGE", config: { text: `Line ${index}` } }));
    const result = await run({ nodes: many });
    expect(llm).toHaveBeenCalledTimes(3); expect(result.nodes).toEqual(many);
  });
});
