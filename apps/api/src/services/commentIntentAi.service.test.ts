import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ chain: vi.fn(), chat: vi.fn(), spend: vi.fn(), usage: vi.fn(), configured: vi.fn(), platform: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  AiProviderKind: { TEXT: "TEXT" }, SecretScope: { CUSTOMER: "CUSTOMER" },
  prisma: { aiUsage: { create: m.usage } },
}));
vi.mock("./aiProviderHub.service", () => ({ resolveProviderChain: m.chain }));
vi.mock("./aiGateway.service", () => ({ chatViaHub: m.chat }));
vi.mock("./aiLimits.service", () => ({ assertAiSpendAllowed: m.spend }));
vi.mock("./ai.service", () => ({ hasConfiguredAiClient: m.configured, runTenantLlmJson: m.platform }));

import { runCommentIntentJson } from "./commentIntentAi.service";

const input = { tenantId: "tenant-1", system: "Classify", prompt: "price?" };
const ownResult = { provider: "OPENAI", model: "gpt-4o-mini", text: '{"rule":"R1","confidence":0.9}', inputTokens: 50, outputTokens: 12 };

beforeEach(() => {
  Object.values(m).forEach((mock) => mock.mockReset());
  m.chain.mockResolvedValue([]);
  m.configured.mockReturnValue(false);
  m.spend.mockResolvedValue(undefined);
  m.usage.mockResolvedValue({ id: "usage-1" });
  m.chat.mockResolvedValue(ownResult);
  m.platform.mockResolvedValue({ rule: "R2", confidence: 0.8 });
});

describe("comment intent AI provider selection", () => {
  it("uses only the tenant's own text-provider scope without a platform key or wallet debit", async () => {
    m.chain.mockResolvedValue([{ hasKey: true }]);
    expect(await runCommentIntentJson(input)).toEqual({ rule: "R1", confidence: 0.9 });
    expect(m.chain).toHaveBeenCalledWith({ scope: "CUSTOMER", tenantId: "tenant-1" }, "TEXT", "AI_AGENTS");
    expect(m.spend).toHaveBeenCalledWith("tenant-1");
    expect(m.chat).toHaveBeenCalledWith({ scope: "CUSTOMER", tenantId: "tenant-1" }, {
      system: "Classify", prompt: "price?", feature: "comment_intent", module: "AI_AGENTS", maxTokens: 60, temperature: 0,
    });
    expect(m.usage).toHaveBeenCalledWith({ data: { tenantId: "tenant-1", model: "gpt-4o-mini", feature: "comment_intent", inputTokens: 50, outputTokens: 12, costInCents: 1, ownKey: true } });
    expect(m.platform).not.toHaveBeenCalled();
  });

  it("keeps the metered platform helper for workspaces without an owned key", async () => {
    m.chain.mockResolvedValue([{ hasKey: false }]);
    m.configured.mockReturnValue(true);
    expect(await runCommentIntentJson(input)).toEqual({ rule: "R2", confidence: 0.8 });
    expect(m.chat).not.toHaveBeenCalled();
    expect(m.spend).not.toHaveBeenCalled();
    expect(m.usage).not.toHaveBeenCalled();
    expect(m.platform).toHaveBeenCalledWith({ ...input, feature: "comment_intent", maxTokens: 60, temperature: 0 });
  });

  it("uses the metered platform fallback after an owned provider fails", async () => {
    m.chain.mockResolvedValue([{ hasKey: true }]);
    m.chat.mockRejectedValue(new Error("private provider failure"));
    m.configured.mockReturnValue(true);
    expect(await runCommentIntentJson(input)).toEqual({ rule: "R2", confidence: 0.8 });
    expect(m.platform).toHaveBeenCalledOnce();
    expect(m.usage).not.toHaveBeenCalled();
  });

  it("returns no match without making a provider call when no usable provider exists", async () => {
    expect(await runCommentIntentJson(input)).toBeNull();
    expect(m.chat).not.toHaveBeenCalled();
    expect(m.platform).not.toHaveBeenCalled();
    expect(m.usage).not.toHaveBeenCalled();
  });

  it("does not bypass a tenant spending denial using platform credits", async () => {
    m.chain.mockResolvedValue([{ hasKey: true }]);
    m.spend.mockRejectedValue(new Error("Monthly spending limit reached"));
    m.configured.mockReturnValue(true);
    await expect(runCommentIntentJson(input)).rejects.toThrow("Monthly spending limit reached");
    expect(m.chat).not.toHaveBeenCalled();
    expect(m.platform).not.toHaveBeenCalled();
  });

  it("records an owned provider call with unusable output and does not bill a second classification", async () => {
    m.chain.mockResolvedValue([{ hasKey: true }]);
    m.chat.mockResolvedValue({ ...ownResult, text: "not json" });
    m.configured.mockReturnValue(true);
    await expect(runCommentIntentJson(input)).rejects.toThrow("unusable comment classification");
    expect(m.usage).toHaveBeenCalledOnce();
    expect(m.platform).not.toHaveBeenCalled();
  });

  it("fails closed when own-key metering cannot be persisted", async () => {
    m.chain.mockResolvedValue([{ hasKey: true }]);
    m.usage.mockRejectedValue(new Error("database unavailable"));
    m.configured.mockReturnValue(true);
    await expect(runCommentIntentJson(input)).rejects.toThrow("database unavailable");
    expect(m.platform).not.toHaveBeenCalled();
  });

  it("records unknown owned models without inventing a token price", async () => {
    m.chain.mockResolvedValue([{ hasKey: true }]);
    m.chat.mockResolvedValue({ ...ownResult, model: "tenant-private-model" });
    await runCommentIntentJson(input);
    expect(m.usage).toHaveBeenCalledWith({ data: expect.objectContaining({ model: "tenant-private-model", ownKey: true, costInCents: 0, inputTokens: 50, outputTokens: 12 }) });
  });
});
