import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { getPlatformSwiftUpiSettings, loadPlatformSwiftUpiCredentials, updatePlatformSwiftUpiSettings } from "./platformSwiftUpiSettings.service";
import { createSecret, listSecrets } from "./secretVault.service";

const mocks = vi.hoisted(() => ({
  findSetting: vi.fn(), upsert: vi.fn(), findSecret: vi.fn(), listSecrets: vi.fn(), createSecret: vi.fn(),
  disable: vi.fn(), lock: vi.fn(), transaction: vi.fn(), audit: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    paymentGatewaySetting: { findUnique: mocks.findSetting, upsert: mocks.upsert },
    secretVaultEntry: { findFirst: mocks.findSecret, findMany: mocks.listSecrets, updateMany: mocks.disable, create: mocks.createSecret },
    $transaction: mocks.transaction,
    $executeRaw: mocks.lock,
  },
}));
vi.mock("./audit.service", () => ({ logAudit: mocks.audit }));

const label = "Platform SwiftUPI checkout";
const webhookSecret = "fixture-swift-webhook-secret";
const actor = { userId: "platform-owner" };
const scope = { scope: "PLATFORM", tenantId: null, provider: "CUSTOM", label };
const apiKey = "sk_live_test-fixture-1234";

function fixture(mode: "test" | "live" = "live", id = "old-version") {
  const secret = { gateway: "SWIFTUPI", enabled: true, mode, apiSecret: apiKey.replace("_live_", `_${mode}_`),
    webhookSecret, issuerName: "Nexadly Technologies Private Limited", baseUrl: "https://app.swiftupi.com", taxBps: 0 };
  return { ...scope, id, last4: "1234", ciphertext: encryptToken(JSON.stringify(secret)) };
}

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubEnv("TENANT_TOKEN_ENCRYPTION_KEY", "fixture-key-for-swiftupi-settings");
  const { prisma } = await import("@nexaflow/db");
  mocks.transaction.mockImplementation(work => work(prisma));
  mocks.findSetting.mockResolvedValue(null);
  mocks.findSecret.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

describe("platform SwiftUPI settings", () => {
  it("does not enable unconfigured or production test checkout", async () => {
    await expect(updatePlatformSwiftUpiSettings({ enabled: true }, actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(updatePlatformSwiftUpiSettings({ apiKey }, actor)).rejects.toHaveProperty("name", "ZodError");
    vi.stubEnv("NODE_ENV", "production");
    await expect(updatePlatformSwiftUpiSettings({ enabled: true, mode: "test", apiKey: "sk_test_fixture", webhookSecret }, actor))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.createSecret).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("encrypts new credential versions and audits only masked settings", async () => {
    const newVersion = fixture("live", "new-version");
    mocks.findSetting.mockResolvedValueOnce({ enabled: false, mode: "test" }).mockResolvedValueOnce({ enabled: true, mode: "live" });
    mocks.findSecret.mockResolvedValueOnce(null).mockResolvedValueOnce(newVersion);

    expect(await updatePlatformSwiftUpiSettings({ enabled: true, mode: "live", apiKey, webhookSecret }, actor)).toEqual({
      enabled: true, mode: "live", configured: true, apiKeyLast4: "1234", hasWebhookSecret: true, webhookPath: "/api/v1/webhooks/swiftupi",
    });
    expect(mocks.disable).toHaveBeenCalledWith({ where: { ...scope, status: "ACTIVE" }, data: { status: "DISABLED" } });
    const saved = mocks.createSecret.mock.calls[0][0].data;
    expect(saved).toMatchObject({ ...scope, last4: "1234", createdByUserId: actor.userId });
    expect(saved.ciphertext).not.toContain(apiKey);
    expect(JSON.parse(decryptToken(saved.ciphertext))).toMatchObject({ apiSecret: apiKey, webhookSecret, baseUrl: "https://app.swiftupi.com" });
    expect(mocks.audit).toHaveBeenCalledWith({ tenantId: null, userId: actor.userId, action: "UPDATE", resource: "PlatformSwiftUpiSettings",
      resourceId: "SWIFTUPI", newValues: { enabled: true, mode: "live", credentialsChanged: true } }, expect.anything());
  });

  it("keeps old orders routable by an immutable platform-only credential even when checkout is off", async () => {
    mocks.findSetting.mockResolvedValue({ enabled: false, mode: "live" });
    mocks.findSecret.mockResolvedValue(fixture());
    expect(await loadPlatformSwiftUpiCredentials()).toBeNull();
    expect(await loadPlatformSwiftUpiCredentials({ credentialId: "old-version" })).toMatchObject({ credentialId: "old-version", value: { apiSecret: apiKey } });
    expect(mocks.findSecret).toHaveBeenLastCalledWith({ where: { ...scope, id: "old-version" }, select: { id: true, ciphertext: true } });
    expect(await getPlatformSwiftUpiSettings()).toMatchObject({ configured: true, enabled: false, apiKeyLast4: "1234" });
  });

  it("keeps platform gateway credentials out of generic vault operations", async () => {
    const ctx = { scope: "PLATFORM" as const, tenantId: null };
    mocks.listSecrets.mockResolvedValue([fixture()]);
    expect(await listSecrets(ctx)).toEqual([]);
    await expect(createSecret(ctx, { provider: "CUSTOM", label, value: apiKey })).rejects.toMatchObject({ statusCode: 403 });
    await expect(createSecret(ctx, { provider: "CUSTOM", label: "renamed", value: apiKey, metadata: { purpose: "PLATFORM_SWIFTUPI_CHECKOUT" } })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.createSecret).not.toHaveBeenCalled();
  });
});
