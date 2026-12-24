import { describe, expect, it } from "vitest";
import { claudeLimits, claudeText, currentClaudeModel, modelPrice } from "./claudeModels";

describe("Claude models", () => {
  it.each([
    ["claude-3-5-haiku-latest", "claude-haiku-5-5"],
    ["claude-3-haiku-20240307", "claude-haiku-5-5"],
    ["claude-3-5-sonnet-20241022", "claude-sonnet-5-6"],
    ["claude-3-7-sonnet-latest", "claude-sonnet-5-6"],
    ["claude-sonnet-4-5", "claude-sonnet-5-6"],
    ["claude-sonnet-4-20250514", "claude-sonnet-5-6"],
    ["claude-3-opus-latest", "claude-opus-5-5"],
  ])("moves the retired %s to %s", (from, to) => expect(currentClaudeModel(from)).toBe(to));

  it.each(["claude-haiku-4-5", "claude-sonnet-4-6", "claude-sonnet-5-5", "claude-opus-4-8", "claude-haiku-5-5", "my-proxy-model"])(
    "keeps %s", (id) => expect(currentClaudeModel(id)).toBe(id));

  it.each(["claude-haiku-5-5", "claude-sonnet-5-6", "claude-sonnet-5"])("sends %s no temperature and leaves room to think", (id) => {
    expect(claudeLimits(id, 400, 0.7)).toEqual({ max_tokens: 4400, output_config: { effort: "low" } });
  });

  it("keeps temperature and the exact limit on models that take them", () => {
    expect(claudeLimits("claude-sonnet-4-6", 400, 0)).toEqual({ max_tokens: 400, temperature: 0 });
    expect(claudeLimits("claude-haiku-4-5", 16)).toEqual({ max_tokens: 16 });
  });

  it("reads the answer after a thinking block and nothing from a refusal", () => {
    expect(claudeText({ content: [{ type: "thinking", thinking: "" }, { type: "text", text: "Hi" }] })).toBe("Hi");
    expect(claudeText({ stop_reason: "refusal", content: [{ type: "text", text: "Par" }] })).toBe("");
    expect(claudeText({ stop_reason: "max_tokens", content: [{ type: "thinking" }] })).toBe("");
  });

  it("prices both offered models", () => {
    expect(modelPrice("claude-haiku-5-5")!.output * 1e6).toBeCloseTo(0.5);
    expect(modelPrice("claude-sonnet-5-6")!.input * 1e6).toBeCloseTo(2);
    expect(modelPrice("unknown")).toBeNull();
  });
});
