import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  encryptToken: vi.fn((s: string) => `enc(${s})`),
  decryptTokenIfNeeded: vi.fn((s: string) => (s?.startsWith("enc(") ? s.slice(4, -1) : s)),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { platformSetting: { findUnique: mocks.findUnique, upsert: mocks.upsert } },
}));
vi.mock("../lib/tokenCrypto", () => ({
  encryptToken: mocks.encryptToken,
  decryptTokenIfNeeded: mocks.decryptTokenIfNeeded,
}));

// Re-import per test so the module-level 30s cache doesn't leak across cases.
async function fresh() {
  vi.resetModules();
  return import("./platformSettings.service");
}

beforeEach(() => {
  mocks.findUnique.mockReset();
  mocks.upsert.mockReset();
  mocks.encryptToken.mockImplementation((s: string) => `enc(${s})`);
  mocks.decryptTokenIfNeeded.mockImplementation((s: string) =>
    s?.startsWith("enc(") ? s.slice(4, -1) : s,
  );
  delete process.env.WEB_URL;
  delete process.env.META_APP_ID;
  delete process.env.META_APP_SECRET;
  delete process.env.META_WEBHOOK_VERIFY_TOKEN;
});

describe("getWebUrl (DB → env → default)", () => {
  it("prefers the stored webUrl", async () => {
    mocks.findUnique.mockResolvedValue({ webUrl: "https://app.acme.com" });
    const m = await fresh();
    expect(await m.getWebUrl()).toBe("https://app.acme.com");
  });

  it("falls back to WEB_URL env when unset", async () => {
    mocks.findUnique.mockResolvedValue({ webUrl: null });
    process.env.WEB_URL = "https://env.example.com";
    const m = await fresh();
    expect(await m.getWebUrl()).toBe("https://env.example.com");
  });

  it("falls back to a neutral localhost default (no hardcoded brand)", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const m = await fresh();
    expect(await m.getWebUrl()).toBe("http://localhost:3000");
  });
});

describe("getMetaAppCredentials", () => {
  it("decrypts the stored app secret and prefers DB over env", async () => {
    mocks.findUnique.mockResolvedValue({
      metaAppId: "app-1",
      metaAppSecretCiphertext: "enc(shh)",
    });
    process.env.META_APP_ID = "env-app";
    const m = await fresh();
    const creds = await m.getMetaAppCredentials();
    expect(creds.appId).toBe("app-1");
    expect(creds.appSecret).toBe("shh");
  });

  it("falls back to env when DB is empty", async () => {
    mocks.findUnique.mockResolvedValue(null);
    process.env.META_APP_ID = "env-app";
    process.env.META_APP_SECRET = "env-secret";
    const m = await fresh();
    const creds = await m.getMetaAppCredentials();
    expect(creds.appId).toBe("env-app");
    expect(creds.appSecret).toBe("env-secret");
  });
});

describe("updatePlatformSettings", () => {
  it("encrypts the app secret and never returns it raw", async () => {
    mocks.upsert.mockResolvedValue({});
    mocks.findUnique.mockResolvedValue({
      webUrl: "https://app.acme.com",
      metaAppSecretCiphertext: "enc(shh)",
    });
    const m = await fresh();
    const view = await m.updatePlatformSettings({
      webUrl: "https://app.acme.com/",
      metaAppSecret: "shh",
    });
    // secret encrypted at rest
    expect(mocks.encryptToken).toHaveBeenCalledWith("shh");
    const upsertArg = mocks.upsert.mock.calls[0][0];
    expect(upsertArg.update.metaAppSecretCiphertext).toBe("enc(shh)");
    // trailing slash normalized
    expect(upsertArg.update.webUrl).toBe("https://app.acme.com");
    // view masks the secret
    expect(view).not.toHaveProperty("metaAppSecret");
    expect(view.hasMetaAppSecret).toBe(true);
  });

  it("clears the secret when clearMetaAppSecret is set", async () => {
    mocks.upsert.mockResolvedValue({});
    mocks.findUnique.mockResolvedValue({});
    const m = await fresh();
    await m.updatePlatformSettings({ clearMetaAppSecret: true });
    expect(mocks.upsert.mock.calls[0][0].update.metaAppSecretCiphertext).toBeNull();
  });

  it("encrypts the webhook verify token and keeps it write-only", async () => {
    mocks.upsert.mockResolvedValue({});
    mocks.findUnique.mockResolvedValue({
      metaWebhookVerifyTokenCiphertext: "enc(verify-me)",
    });
    const m = await fresh();
    const view = await m.updatePlatformSettings({
      metaWebhookVerifyToken: "verify-me",
    });
    const update = mocks.upsert.mock.calls[0][0].update;
    expect(update.metaWebhookVerifyTokenCiphertext).toBe("enc(verify-me)");
    expect(update.metaWebhookVerifyToken).toBeNull();
    expect(view).not.toHaveProperty("metaWebhookVerifyToken");
    expect(view.hasMetaWebhookVerifyToken).toBe(true);
  });
});

describe("getMetaWebhookVerifyToken", () => {
  it("decrypts the stored ciphertext", async () => {
    mocks.findUnique.mockResolvedValue({
      metaWebhookVerifyTokenCiphertext: "enc(db-token)",
    });
    const m = await fresh();
    expect(await m.getMetaWebhookVerifyToken()).toBe("db-token");
  });

  it("supports the legacy plaintext value during migration", async () => {
    mocks.findUnique.mockResolvedValue({
      metaWebhookVerifyToken: "legacy-token",
      metaWebhookVerifyTokenCiphertext: null,
    });
    const m = await fresh();
    expect(await m.getMetaWebhookVerifyToken()).toBe("legacy-token");
  });
});
