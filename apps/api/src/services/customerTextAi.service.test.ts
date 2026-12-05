import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiProviderKey, AiProviderKind, SecretScope, SecretStatus } from "@nexaflow/db";
import { z } from "zod";

const m = vi.hoisted(() => ({ chain: vi.fn(), secrets: vi.fn(), chat: vi.fn(), usage: vi.fn(), wallet: vi.fn(), debit: vi.fn(), platform: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { secretVaultEntry: { findMany: m.secrets } } }));
vi.mock("./aiProviderHub.service", () => ({ resolveProviderChain: m.chain }));
vi.mock("./aiGateway.service", async original => ({ ...await original<typeof import("./aiGateway.service")>(), chatViaHub: m.chat }));
vi.mock("./aiCostManager.service", () => ({ recordAiUsage: m.usage }));
vi.mock("./billing.service", () => ({ assertCanAffordAi: m.wallet, debitAi: m.debit }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: m.platform }; } }));
import { assertCustomerTextAiActor, customerTextAiCapability, runCustomerTextAiJson } from "./customerTextAi.service";

const entry = (over: Record<string, unknown> = {}) => ({ id: "provider-a", provider: AiProviderKey.OPENAI, kind: AiProviderKind.TEXT, defaultModel: "gpt-4o-mini", baseUrl: null, secretId: "key-a", hasKey: true, ...over });
const input = () => ({ tenantId: "tenant-a", userId: "user-a", module: "COPYWRITING" as const, feature: "copywriting_byok", prompt: "A draft", system: "Return JSON", maxTokens: 800, temperature: 0.4, schema: z.object({ text: z.string().min(1) }).strict() });
beforeEach(() => { vi.clearAllMocks(); m.chain.mockResolvedValue([entry()]); m.secrets.mockResolvedValue([{ id: "key-a" }]); m.chat.mockResolvedValue({ provider: "OPENAI", model: "own-model", text: '{"text":"Draft"}', inputTokens: 10, outputTokens: 4 }); m.usage.mockResolvedValue(undefined); });

describe("customer-owned copy and optimizer AI", () => {
  it.each(["COPYWRITING", "ADS_OPTIMIZER"] as const)("checks only own active %s configuration without generating or decrypting", async module => {
    expect(await customerTextAiCapability("tenant-a", module)).toMatchObject({ available: true });
    expect(m.chain).toHaveBeenCalledExactlyOnceWith({ scope: SecretScope.CUSTOMER, tenantId: "tenant-a" }, AiProviderKind.TEXT, module);
    expect(m.secrets).toHaveBeenCalledExactlyOnceWith({ where: { id: { in: ["key-a"] }, scope: SecretScope.CUSTOMER, tenantId: "tenant-a", status: SecretStatus.ACTIVE }, select: { id: true } });
    expect(m.chat).not.toHaveBeenCalled(); expect(m.usage).not.toHaveBeenCalled();
  });
  it.each([
    [], [entry({ hasKey: false, secretId: null })], [entry({ provider: AiProviderKey.REPLICATE })],
    [entry({ provider: AiProviderKey.CUSTOM, defaultModel: null })], [entry({ provider: AiProviderKey.CUSTOM, baseUrl: null })],
    [entry({ provider: AiProviderKey.AZURE_OPENAI, defaultModel: null })], [entry({ provider: AiProviderKey.AZURE_OPENAI, baseUrl: null })],
    [entry({ baseUrl: "http://api.example.test" })], [entry({ baseUrl: "https://user:password@api.example.test" })],
  ].map(chain => [chain]))("fails closed for missing or uncallable configuration (%j)", async chain => {
    m.chain.mockResolvedValue(chain);
    expect(await customerTextAiCapability("tenant-a", "COPYWRITING")).toMatchObject({ available: false });
    expect(m.secrets).not.toHaveBeenCalled(); expect(m.chat).not.toHaveBeenCalled();
  });
  it("does not treat a disabled, deleted or foreign vault pointer as available", async () => {
    m.secrets.mockResolvedValue([]);
    expect(await customerTextAiCapability("tenant-a", "COPYWRITING")).toMatchObject({ available: false });
    await expect(runCustomerTextAiJson(input())).rejects.toMatchObject({ statusCode: 400 });
    expect(m.chat).not.toHaveBeenCalled();
  });
  it.each(["module removed", "key deactivated"])("rechecks after an earlier capability before generation: %s", async change => {
    expect((await customerTextAiCapability("tenant-a", "COPYWRITING")).available).toBe(true);
    if (change === "module removed") m.chain.mockResolvedValue([]); else m.secrets.mockResolvedValue([]);
    await expect(runCustomerTextAiJson(input())).rejects.toMatchObject({ statusCode: 400 });
    expect(m.chat).not.toHaveBeenCalled(); expect(m.platform).not.toHaveBeenCalled(); expect(m.wallet).not.toHaveBeenCalled();
  });
  it("uses the own bound Hub and records provider usage without wallet or platform fallback", async () => {
    expect(await runCustomerTextAiJson(input())).toEqual({ text: "Draft" });
    expect(m.chat).toHaveBeenCalledExactlyOnceWith({ scope: SecretScope.CUSTOMER, tenantId: "tenant-a" }, expect.objectContaining({ module: "COPYWRITING", kind: "TEXT", feature: "copywriting_byok", userId: "user-a" }));
    expect(m.usage).toHaveBeenCalledExactlyOnceWith("tenant-a", { model: "own-model", feature: "copywriting_byok", inputTokens: 10, outputTokens: 4 });
    expect(m.wallet).not.toHaveBeenCalled(); expect(m.debit).not.toHaveBeenCalled(); expect(m.platform).not.toHaveBeenCalled();
  });
  it("does not expose provider credentials, payloads or raw failure details", async () => {
    m.chat.mockRejectedValue(new Error("key=private-fixture-key raw-provider-body"));
    const error = await runCustomerTextAiJson(input()).catch(error => error);
    expect(error).toMatchObject({ statusCode: 502 }); expect(error.message).toContain("Check its connection");
    expect(error.message).not.toContain("private-fixture-key"); expect(error.message).not.toContain("raw-provider-body");
    expect(m.usage).not.toHaveBeenCalled(); expect(m.platform).not.toHaveBeenCalled();
  });
  it.each([{ label: "non-JSON", text: "Not JSON" }, { label: "malformed", text: "{broken}" }, { label: "empty", text: '{"text":""}' }, { label: "extra fields", text: '{"text":"Draft","secret":"unexpected"}' }, { label: "oversized", text: "x".repeat(100_001) }])("rejects invalid output without applying it: $label", async ({ text }) => {
    m.chat.mockResolvedValue({ model: "own-model", text, inputTokens: 10, outputTokens: 4 });
    await expect(runCustomerTextAiJson(input())).rejects.toMatchObject({ statusCode: 502, message: expect.stringContaining("invalid draft") });
    expect(m.usage).toHaveBeenCalledOnce(); expect(m.debit).not.toHaveBeenCalled();
  });
  it("preserves the copy API shape using validated own-provider variants", async () => {
    m.chat.mockResolvedValue({ model: "own-model", text: '{"variants":[{"text":" Reviewed copy "}]}', inputTokens: 10, outputTokens: 4 });
    const { generateCopy } = await import("./ai.service");
    const variants = await generateCopy("tenant-a", { prompt: "Promote an honest offer", channel: "facebook_ad", variantCount: 3 });
    expect(variants).toEqual([{ id: expect.any(String), text: "Reviewed copy" }]);
    expect(m.chat).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", scope: "CUSTOMER" }), expect.objectContaining({ module: "COPYWRITING" }));
    expect(m.wallet).not.toHaveBeenCalled(); expect(m.debit).not.toHaveBeenCalled(); expect(m.platform).not.toHaveBeenCalled();
  });
  it.each(["AGENT", "SUPER_ADMIN", "WHITE_LABEL_ADMIN", undefined])("rejects non-customer actor %s", role => { expect(() => assertCustomerTextAiActor(role)).toThrow(); });
  it.each(["BUSINESS_ADMIN", "TEAM_LEAD"])("allows the own verified %s but denies support impersonation", role => {
    expect(() => assertCustomerTextAiActor(role)).not.toThrow();
    expect(() => assertCustomerTextAiActor(role, "support-user")).toThrow();
    expect(() => assertCustomerTextAiActor(role, undefined, true)).toThrow();
  });
});
