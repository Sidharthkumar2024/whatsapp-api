import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiProviderKey, AiProviderKind, SecretScope } from "@nexaflow/db";
const m = vi.hoisted(() => ({ chain: vi.fn(), key: vi.fn(), request: vi.fn(), log: vi.fn() }));
vi.mock("./aiProviderHub.service", () => ({ resolveProviderChain: m.chain, getProvider: vi.fn() }));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: m.key }));
vi.mock("./aiProviderKeyLog.service", () => ({ logKeyEvent: m.log, scrubDetail: (text: string) => text }));
vi.mock("./flow/flowHttp", () => ({ requestPublicUrl: m.request }));
import { chatViaHub } from "./aiGateway.service";
const entry = { id: "own", provider: AiProviderKey.OPENAI, kind: AiProviderKind.TEXT, defaultModel: "own-model", secretId: "own-key", baseUrl: null, hasKey: true };
beforeEach(() => { vi.clearAllMocks(); m.chain.mockResolvedValue([entry]); m.key.mockResolvedValue("local-fixture-private-key"); m.log.mockResolvedValue(undefined); m.request.mockResolvedValue({ status: 200, body: JSON.stringify({ choices: [{ message: { content: '{"text":"draft"}' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }) }); vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unbounded fetch must not run"))); });
afterEach(() => vi.unstubAllGlobals());
describe("bounded customer text transport", () => {
  it.each(["COPYWRITING", "ADS_OPTIMIZER"] as const)("uses existing pinned HTTPS/no-redirect/bounded transport for %s", async module => {
    expect(await chatViaHub({ scope: SecretScope.CUSTOMER, tenantId: "tenant-a" }, { prompt: "Draft", module })).toMatchObject({ text: '{"text":"draft"}', model: "own-model" });
    expect(m.request).toHaveBeenCalledExactlyOnceWith("https://api.openai.com/v1/chat/completions", expect.objectContaining({ httpsOnly: true, maxResponseBytes: 1024 * 1024, method: "POST", signal: expect.any(AbortSignal) }));
    expect(m.request.mock.calls[0][1]).not.toHaveProperty("redirect");
    expect(m.key).toHaveBeenCalledExactlyOnceWith({ scope: "CUSTOMER", tenantId: "tenant-a" }, "own-key"); expect(fetch).not.toHaveBeenCalled();
  });
  it.each([{ status: 302, body: "redirect" }, { status: 200, body: null }, { status: 403, body: "private-body" }, { status: 200, body: "broken" }])("rejects redirects, oversized/null, unauthorized or malformed responses (%j)", async response => {
    m.request.mockResolvedValue(response);
    await expect(chatViaHub({ scope: SecretScope.CUSTOMER, tenantId: "tenant-a" }, { prompt: "Draft", module: "COPYWRITING" })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not open a provider request after its own key is disabled", async () => {
    m.key.mockResolvedValue(null);
    await expect(chatViaHub({ scope: SecretScope.CUSTOMER, tenantId: "tenant-a" }, { prompt: "Draft", module: "COPYWRITING" })).rejects.toThrow();
    expect(m.request).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("propagates public-destination rejection without fetching a private custom endpoint", async () => {
    m.chain.mockResolvedValue([{ ...entry, provider: AiProviderKey.CUSTOM, baseUrl: "https://127.0.0.1/internal" }]);
    m.request.mockRejectedValue(new Error("Destination must be public"));
    await expect(chatViaHub({ scope: SecretScope.CUSTOMER, tenantId: "tenant-a" }, { prompt: "Draft", module: "COPYWRITING" })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});
