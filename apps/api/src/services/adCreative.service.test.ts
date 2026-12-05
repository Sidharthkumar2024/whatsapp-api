import sharp from "sharp";
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ configs: vi.fn(), secret: vi.fn(), testEvent: vi.fn(), resolve: vi.fn(), log: vi.fn(), store: vi.fn(), redis: vi.fn(), set: vi.fn(), release: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { aiProviderConfig: { findMany: mocks.configs }, secretVaultEntry: { findFirst: mocks.secret }, aiProviderKeyEvent: { findFirst: mocks.testEvent } } }));
vi.mock("./secretVault.service", () => ({ resolveSecretValue: mocks.resolve }));
vi.mock("./aiProviderKeyLog.service", () => ({ logKeyEvent: mocks.log }));
vi.mock("./chatMediaStorage.service", () => ({ storeChatUpload: mocks.store }));
vi.mock("../lib/redis", () => ({ getRedis: mocks.redis }));
import { AD_CREATIVE_MODEL, generateAdCreativeVariants, getAdCreativeCapabilities } from "./adCreative.service";

const old = new Date("2026-11-28T00:00:00Z"), tested = new Date("2026-11-28T01:00:00Z");
const config = { id: "customer-provider", tenantId: "workspace-a", scope: "CUSTOMER", provider: "OPENAI", kind: "TEXT", status: "ACTIVE", secretId: "customer-secret", baseUrl: null, label: "Own key", updatedAt: old };
let png: Buffer;
beforeAll(async () => { png = await sharp({ create: { width: 32, height: 40, channels: 3, background: "#119944" } }).png().toBuffer(); });
const request = () => ({ tenantId: "workspace-a", userId: "owner", image: png, mimeType: "image/png", format: "FEED" as const, brief: "Show the product on a simple clean background" });
const provider = (data: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.configs.mockResolvedValue([config]); mocks.secret.mockResolvedValue({ id: "customer-secret", updatedAt: old });
  mocks.testEvent.mockResolvedValue({ ok: true, createdAt: tested }); mocks.resolve.mockResolvedValue("customer-key-only");
  mocks.redis.mockResolvedValue({ set: mocks.set, eval: mocks.release }); mocks.set.mockResolvedValue("OK"); mocks.release.mockResolvedValue(1);
  mocks.store.mockImplementation(async ({ tenantId, buffer }) => ({ id: `output-${mocks.store.mock.calls.length}`, url: `/api/v1/media/file/${tenantId}/generated.jpg`, sizeBytes: buffer.length }));
  mocks.log.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe("customer-key AI image creative", () => {
  it("capabilities inspect only the customer's active scoped OpenAI config and latest verified key state without a provider call", async () => {
    const fetchMock = provider({}); vi.stubGlobal("fetch", fetchMock);
    expect(await getAdCreativeCapabilities("workspace-a")).toMatchObject({ available: true, model: "gpt-image-1.5" });
    expect(mocks.configs).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "workspace-a", scope: "CUSTOMER", provider: "OPENAI", status: "ACTIVE", secretId: { not: null } }) }));
    expect(mocks.secret).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "customer-secret", tenantId: "workspace-a", scope: "CUSTOMER", status: "ACTIVE" } }));
    expect(mocks.testEvent).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "workspace-a", configId: config.id, action: "test" }), orderBy: { createdAt: "desc" } }));
    expect(mocks.resolve).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["absent", "failed", "rotated", "changed-config", "proxy"])("keeps %s connections unavailable without using a platform fallback", async reason => {
    if (reason === "absent") mocks.configs.mockResolvedValue([]);
    if (reason === "failed") mocks.testEvent.mockResolvedValue({ ok: false, createdAt: tested });
    if (reason === "rotated") mocks.secret.mockResolvedValue({ updatedAt: new Date("2026-11-28T02:00:00Z") });
    if (reason === "changed-config") mocks.configs.mockResolvedValue([{ ...config, updatedAt: new Date("2026-11-28T02:00:00Z") }]);
    if (reason === "proxy") mocks.configs.mockResolvedValue([{ ...config, baseUrl: "https://custom.invalid/v1" }]);
    const fetchMock = provider({}); vi.stubGlobal("fetch", fetchMock);
    expect(await getAdCreativeCapabilities("workspace-a")).toMatchObject({ available: false, model: AD_CREATIVE_MODEL });
    await expect(generateAdCreativeVariants(request())).rejects.toThrow("own OpenAI API key");
    expect(fetchMock).not.toHaveBeenCalled(); expect(mocks.resolve).not.toHaveBeenCalled();
  });

  it.each(["FEED", "STORY", "SQUARE"] as const)("creates at most two %s JPEG variants through one bounded explicit edit with the tenant key", async format => {
    const fetchMock = provider({ data: [{ b64_json: png.toString("base64") }, { b64_json: png.toString("base64") }], usage: { input_tokens: 10, output_tokens: 30 } }); vi.stubGlobal("fetch", fetchMock);
    const result = await generateAdCreativeVariants({ ...request(), format });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/images/edits");
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: "Bearer customer-key-only" } });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    const form = options.body as FormData;
    expect(form.get("model")).toBe("gpt-image-1.5"); expect(form.get("n")).toBe("2");
    expect(form.get("size")).toBe(format === "SQUARE" ? "1024x1024" : "1024x1536");
    expect(form.get("output_format")).toBe("jpeg"); expect(form.get("response_format")).toBeNull();
    expect((form.get("image") as Blob).type).toBe("image/png");
    expect(mocks.resolve).toHaveBeenCalledExactlyOnceWith({ scope: "CUSTOMER", tenantId: "workspace-a" }, "customer-secret");
    const [width, height] = format === "FEED" ? [1440, 1800] : format === "STORY" ? [1440, 2560] : [1080, 1080];
    expect(result).toMatchObject({ model: AD_CREATIVE_MODEL, format, variants: [expect.objectContaining({ width, height, mimeType: "image/jpeg" }), expect.objectContaining({ width, height })] });
    for (const [stored] of mocks.store.mock.calls) {
      expect(stored).toMatchObject({ tenantId: "workspace-a", ext: "jpg", mimeType: "image/jpeg" });
      expect(await sharp(stored.buffer).metadata()).toMatchObject({ format: "jpeg", width, height });
    }
    expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({ ctx: { scope: "CUSTOMER", tenantId: "workspace-a" }, ok: true, model: AD_CREATIVE_MODEL, feature: "ad_creative_variants", inputTokens: 10, outputTokens: 30 }));
    expect(mocks.release).toHaveBeenCalledWith(expect.stringContaining("ARGV[1]"), { keys: ["ad-creative:{workspace-a}:lock"], arguments: [expect.any(String)] });
  });

  it("rejects corrupt/spoofed/oversized input before resolving a key or calling a provider", async () => {
    const fetchMock = provider({}); vi.stubGlobal("fetch", fetchMock);
    for (const input of [{ image: Buffer.from("invalid") }, { mimeType: "image/jpeg" }, { image: Buffer.alloc(5 * 1024 * 1024 + 1) }]) await expect(generateAdCreativeVariants({ ...request(), ...input })).rejects.toThrow(/JPEG or PNG/);
    expect(mocks.resolve).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not call the provider when workspace concurrency control fails or is occupied", async () => {
    const fetchMock = provider({}); vi.stubGlobal("fetch", fetchMock);
    mocks.set.mockResolvedValueOnce(null);
    await expect(generateAdCreativeVariants(request())).rejects.toMatchObject({ statusCode: 409 });
    mocks.redis.mockRejectedValueOnce(new Error("Redis unavailable"));
    await expect(generateAdCreativeVariants(request())).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not expose provider errors, retry failed calls or store URL-only/oversized image responses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("customer-key-only internal-provider-details", { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ url: "https://untrusted.invalid/image.jpg" }] })))
      .mockResolvedValueOnce(new Response("{}", { headers: { "Content-Length": String(17 * 1024 * 1024) } }));
    vi.stubGlobal("fetch", fetchMock);
    for (let index = 0; index < 3; index++) {
      await expect(generateAdCreativeVariants(request())).rejects.toThrow(index === 0 ? "did not authorize" : "provider charge may have occurred");
      expect(fetchMock).toHaveBeenCalledTimes(index + 1);
    }
    expect(mocks.store).not.toHaveBeenCalled();
    expect(mocks.log).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("internal-provider-details");
  });
});
