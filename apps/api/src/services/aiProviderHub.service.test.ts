import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AiProviderKey,
  AiProviderKind,
  AiProviderStatus,
  Prisma,
  SecretScope,
} from "@nexaflow/db";
import { UserRole, ApiError } from "@nexaflow/shared";
import {
  createProvider,
  deriveProviderContext,
  orderProviderChain,
  resolveProviderChain,
  toSafeProviderConfig,
  updateProvider,
} from "./aiProviderHub.service";

const provider = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { aiProviderConfig: provider },
}));

function row(over: Partial<Parameters<typeof toSafeProviderConfig>[0]> = {}) {
  return {
    id: "p1",
    scope: SecretScope.PLATFORM,
    tenantId: null,
    provider: AiProviderKey.OPENAI,
    kind: AiProviderKind.TEXT,
    label: "Prod OpenAI",
    secretId: null,
    defaultModel: "gpt-4o",
    models: ["gpt-4o", "gpt-4o-mini"],
    baseUrl: null,
    priority: 100,
    isDefault: false,
    status: AiProviderStatus.ACTIVE,
    metadata: null,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-02"),
    ...over,
  };
}

describe("deriveProviderContext (reused from vault)", () => {
  it("maps roles to scopes", () => {
    expect(deriveProviderContext(UserRole.SUPER_ADMIN, "t")).toEqual({
      scope: SecretScope.PLATFORM,
      tenantId: null,
    });
    expect(deriveProviderContext(UserRole.WHITE_LABEL_ADMIN, "p1")).toEqual({
      scope: SecretScope.PARTNER,
      tenantId: "p1",
    });
    expect(deriveProviderContext(UserRole.BUSINESS_ADMIN, "c1")).toEqual({
      scope: SecretScope.CUSTOMER,
      tenantId: "c1",
    });
  });
  it("rejects disallowed roles", () => {
    expect(() => deriveProviderContext(UserRole.AGENT, "c1")).toThrow(ApiError);
  });
});

describe("toSafeProviderConfig", () => {
  it("derives hasKey from secretId and parses metadata", () => {
    const safe = toSafeProviderConfig(
      row({ secretId: "sv_123", metadata: '{"region":"us"}' }),
    );
    expect(safe.hasKey).toBe(true);
    expect(safe.metadata).toEqual({ region: "us" });
  });
  it("hasKey false when no secret", () => {
    expect(toSafeProviderConfig(row()).hasKey).toBe(false);
  });
});

describe("orderProviderChain", () => {
  it("drops DISABLED configs", () => {
    const chain = orderProviderChain([
      row({ id: "a", status: AiProviderStatus.DISABLED }),
      row({ id: "b", status: AiProviderStatus.ACTIVE }),
    ]);
    expect(chain.map((c) => c.id)).toEqual(["b"]);
  });

  it("puts the default first, then ascending priority", () => {
    const chain = orderProviderChain([
      row({ id: "low", priority: 50, isDefault: false }),
      row({ id: "def", priority: 200, isDefault: true }),
      row({ id: "hi", priority: 150, isDefault: false }),
    ]);
    expect(chain.map((c) => c.id)).toEqual(["def", "low", "hi"]);
  });

  it("breaks priority ties by oldest first", () => {
    const chain = orderProviderChain([
      row({ id: "new", priority: 100, createdAt: new Date("2026-02-01") }),
      row({ id: "old", priority: 100, createdAt: new Date("2026-01-01") }),
    ]);
    expect(chain.map((c) => c.id)).toEqual(["old", "new"]);
  });

  it("does not mutate the input array", () => {
    const input = [row({ id: "a", priority: 200 }), row({ id: "b", priority: 1 })];
    const before = input.map((c) => c.id);
    orderProviderChain(input);
    expect(input.map((c) => c.id)).toEqual(before);
  });
});

describe("customer text provider module selection", () => {
  const ctx = { scope: SecretScope.CUSTOMER, tenantId: "workspace-one" } as const;
  const customer = row({ ...ctx, metadata: null });

  beforeEach(() => {
    vi.resetAllMocks();
    provider.findFirst.mockResolvedValue(customer);
    provider.findMany.mockResolvedValue([]);
    provider.update.mockImplementation(async ({ data }) => ({ ...customer, ...data }));
    provider.create.mockImplementation(async ({ data }) => ({ ...customer, ...data, isDefault: false }));
  });

  it("stores typed assignments while keeping ordinary metadata, including when metadata is sent on create", async () => {
    provider.findFirst.mockResolvedValueOnce(null);
    const created = await createProvider(ctx, {
      provider: AiProviderKey.OPENAI,
      label: "Workspace key",
      metadata: { region: "us", nexaFlowCustomerModulesV1: ["VOICE_PREVIEW"] },
      modules: ["AI_AGENTS"],
    });
    expect(created).toMatchObject({ modules: ["AI_AGENTS"], metadata: { region: "us" } });
    const metadata = provider.create.mock.calls[0][0].data.metadata;
    expect(JSON.parse(metadata)).toEqual({ region: "us", nexaFlowCustomerModulesV1: ["AI_AGENTS"] });
  });

  it("preserves existing assignments during generic metadata writes and preserves ordinary metadata on module writes", async () => {
    const metadata = '{"region":"us","nexaFlowCustomerModulesV1":["AI_AGENTS"]}';
    provider.findFirst.mockResolvedValue({ ...customer, metadata });
    const genericWrite = await updateProvider(ctx, customer.id, {
      metadata: { region: "eu", nexaFlowCustomerModulesV1: ["VOICE_PREVIEW"] },
    });
    expect(genericWrite).toMatchObject({ modules: ["AI_AGENTS"], metadata: { region: "eu" } });
    expect(provider.update.mock.calls[0][0].where).toEqual({ id: customer.id, ...ctx, metadata });
    const excluded = await updateProvider(ctx, customer.id, { modules: [] });
    expect(excluded).toMatchObject({ modules: [], metadata: { region: "us" } });
    const restored = await updateProvider(ctx, customer.id, { modules: null });
    expect(restored).toMatchObject({ modules: null, metadata: { region: "us" } });
  });

  it("requires customer TEXT scope and a standard endpoint for Voice Preview", async () => {
    await expect(createProvider({ scope: SecretScope.PLATFORM, tenantId: null }, {
      provider: AiProviderKey.OPENAI, label: "Platform key", modules: [],
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(createProvider(ctx, {
      provider: AiProviderKey.OPENAI, kind: AiProviderKind.EMBEDDING, label: "Embeddings", modules: ["AI_AGENTS"],
    })).rejects.toMatchObject({ statusCode: 400 });
    await expect(updateProvider(ctx, customer.id, {
      baseUrl: "https://alternative.example.test", modules: ["VOICE_PREVIEW"],
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(provider.create).not.toHaveBeenCalled();
    expect(provider.update).not.toHaveBeenCalled();
  });

  it("keeps older unassigned configs eligible and selects only the requested module's configs", async () => {
    provider.findMany.mockResolvedValue([
      { ...customer, id: "legacy", priority: 10 },
      { ...customer, id: "voice", priority: 5, metadata: '{"nexaFlowCustomerModulesV1":["VOICE_PREVIEW"]}' },
      { ...customer, id: "agent", priority: 20, metadata: '{"nexaFlowCustomerModulesV1":["AI_AGENTS"]}' },
      { ...customer, id: "neither", isDefault: true, metadata: '{"nexaFlowCustomerModulesV1":[]}' },
    ]);
    const forAgents = await resolveProviderChain(ctx, AiProviderKind.TEXT, "AI_AGENTS");
    const forVoice = await resolveProviderChain(ctx, AiProviderKind.TEXT, "VOICE_PREVIEW");
    const legacyGeneric = await resolveProviderChain(ctx);
    expect(forAgents.map((entry) => entry.id)).toEqual(["legacy", "agent"]);
    expect(forVoice.map((entry) => entry.id)).toEqual(["voice", "legacy"]);
    expect(legacyGeneric.map((entry) => entry.id)).toEqual(["neither", "voice", "legacy", "agent"]);
    expect(provider.findMany).toHaveBeenCalledWith({
      where: { ...ctx, kind: AiProviderKind.TEXT, status: AiProviderStatus.ACTIVE },
    });
  });

  it("reports a conflict instead of overwriting updated module metadata", async () => {
    provider.update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Write conflict", { code: "P2025", clientVersion: "test" }));
    await expect(updateProvider(ctx, customer.id, { modules: [] })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("explicit opt-in for customer copywriting and ads analysis", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it.each(["COPYWRITING", "ADS_OPTIMIZER"] as const)("rejects an unsupported Replicate text module %s before writes", async module => {
    await expect(createProvider({ scope: SecretScope.CUSTOMER, tenantId: "t" }, { provider: AiProviderKey.REPLICATE, label: "Images", modules: [module] })).rejects.toThrow(/supported text AI provider/);
    expect(provider.create).not.toHaveBeenCalled();
  });
  it.each(["COPYWRITING", "ADS_OPTIMIZER"] as const)("does not enable %s on legacy/null or unrelated module selection", async module => {
    provider.findMany.mockResolvedValue([
      row({ id: "legacy", scope: SecretScope.CUSTOMER, tenantId: "t" }),
      row({ id: "agents", scope: SecretScope.CUSTOMER, tenantId: "t", metadata: '{"nexaFlowCustomerModulesV1":["AI_AGENTS"]}' }),
      row({ id: "explicit", scope: SecretScope.CUSTOMER, tenantId: "t", metadata: JSON.stringify({ nexaFlowCustomerModulesV1: [module] }) }),
    ]);
    expect((await resolveProviderChain({ scope: SecretScope.CUSTOMER, tenantId: "t" }, AiProviderKind.TEXT, module)).map(item => item.id)).toEqual(["explicit"]);
    expect(provider.findMany).toHaveBeenCalledWith({ where: { scope: SecretScope.CUSTOMER, tenantId: "t", kind: AiProviderKind.TEXT, status: AiProviderStatus.ACTIVE } });
  });
  it.each(["AI_AGENTS", "VOICE_PREVIEW"] as const)("keeps legacy null selection for %s", async module => {
    provider.findMany.mockResolvedValue([row({ id: "legacy", scope: SecretScope.CUSTOMER, tenantId: "t" })]);
    expect((await resolveProviderChain({ scope: SecretScope.CUSTOMER, tenantId: "t" }, AiProviderKind.TEXT, module)).map(item => item.id)).toEqual(["legacy"]);
  });
});
