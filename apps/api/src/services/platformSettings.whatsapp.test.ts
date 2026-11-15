import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  platformFindUnique: vi.fn(),
  tenantCount: vi.fn(),
  providerRouteCount: vi.fn(),
  providerIncidentCount: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    platformSetting: { findUnique: mocks.platformFindUnique },
    tenant: { count: mocks.tenantCount },
    providerRoute: { count: mocks.providerRouteCount },
    providerIncident: { count: mocks.providerIncidentCount },
  },
}));

vi.mock("../lib/tokenCrypto", () => ({
  encryptToken: vi.fn((value: string) => `enc(${value})`),
  decryptTokenIfNeeded: vi.fn((value: string | null) =>
    value?.startsWith("enc(") ? value.slice(4, -1) : value,
  ),
}));

async function fresh() {
  vi.resetModules();
  return import("./platformSettings.service");
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.META_APP_ID;
  delete process.env.META_APP_SECRET;
  delete process.env.META_CONFIG_ID;
  delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  delete process.env.WHATSAPP_WEBHOOK_TOKEN;
  delete process.env.META_GRAPH_BASE_URL;
  delete process.env.API_URL;
  delete process.env.WEB_URL;
});

describe("SuperAdmin WhatsApp API overview", () => {
  it("returns redacted readiness, workspace health, and routing counts", async () => {
    mocks.platformFindUnique.mockResolvedValue({
      webUrl: "https://app.example.com",
      apiUrl: "https://api.example.com",
      metaAppId: "123456",
      metaConfigId: "789012",
      metaWebhookVerifyToken: null,
      metaWebhookVerifyTokenCiphertext: "enc(verify-token)",
      metaAppSecretCiphertext: "enc(app-secret)",
      reviewRequestEnabled: false,
      reviewWabaId: null,
      reviewWabaPhoneNumberId: null,
      reviewWabaAccessTokenCiphertext: null,
      reviewTemplateIds: [],
      whatsappNotificationsEnabled: false,
      loginAlertTemplateId: null,
      inboundReplyTemplateId: null,
      reportReadyTemplateId: null,
    });
    mocks.tenantCount
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    mocks.providerRouteCount
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(3);
    mocks.providerIncidentCount.mockResolvedValue(1);

    const service = await fresh();
    const result = await service.getWhatsAppApiOverview();

    expect(result.readiness).toMatchObject({
      status: "READY",
      appIdConfigured: true,
      appSecretConfigured: true,
      embeddedSignupConfigured: true,
      webhookVerifyTokenConfigured: true,
      webhookHttpsReady: true,
    });
    expect(result.workspaces).toEqual({
      total: 8,
      connected: 5,
      pending: 3,
      needsAttention: 2,
      tokenExpiring: 1,
      qualityAtRisk: 1,
    });
    expect(result.routing).toEqual({ configured: 4, active: 3, openIncidents: 1 });
    expect(result.endpoints.webhookCallbackUrl).toBe(
      "https://api.example.com/webhooks/whatsapp",
    );
    expect(JSON.stringify(result)).not.toContain("app-secret");
    expect(JSON.stringify(result)).not.toContain("verify-token");
  });

  it.each([
    "http://api.example.com",
    "http://localhost:3001",
    "https://api.localhost:3001",
    "https://127.0.0.2:3001",
    "https://[::1]:3001",
    "https://192.168.0.1:3001",
  ])("displays the callback at %s without marking it public HTTPS", async (apiUrl) => {
    mocks.platformFindUnique.mockResolvedValue(null);
    process.env.API_URL = apiUrl;
    process.env.META_APP_ID = "123456";
    process.env.META_APP_SECRET = "app-secret";
    process.env.META_CONFIG_ID = "789012";
    process.env.META_WEBHOOK_VERIFY_TOKEN = "verify-token";

    const service = await fresh();
    const result = await service.getWhatsAppApiOverview();

    expect(result.readiness).toMatchObject({
      status: "ACTION_REQUIRED",
      webhookHttpsReady: false,
      missing: ["Public HTTPS webhook URL"],
    });
    expect(result.endpoints.webhookCallbackUrl).toBe(`${apiUrl}/webhooks/whatsapp`);
  });

  it("reports invalid IDs and placeholder credentials as missing", async () => {
    mocks.platformFindUnique.mockResolvedValue(null);
    process.env.API_URL = "https://api.example.com";
    process.env.META_APP_ID = "invalid-app";
    process.env.META_APP_SECRET = "your_meta_app_secret";
    process.env.META_CONFIG_ID = "your_meta_embedded_signup_config_id";
    process.env.WHATSAPP_WEBHOOK_TOKEN = "your_webhook_verification_token";

    const service = await fresh();
    const result = await service.getWhatsAppApiOverview();

    expect(result.readiness).toEqual({
      status: "ACTION_REQUIRED",
      appIdConfigured: false,
      appSecretConfigured: false,
      embeddedSignupConfigured: false,
      webhookVerifyTokenConfigured: false,
      webhookHttpsReady: true,
      missing: ["Meta App ID", "Meta App Secret", "Embedded Signup configuration ID", "Webhook verify token"],
    });
  });

  it("tests the saved Meta app without returning the app secret", async () => {
    mocks.platformFindUnique.mockResolvedValue({
      metaAppId: "123456",
      metaAppSecretCiphertext: "enc(app-secret)",
    });
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "123456", name: "NexaFlow WhatsApp" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const service = await fresh();
    const result = await service.testMetaWhatsAppApp(fetchImpl);

    expect(result).toEqual({
      connected: true,
      appId: "123456",
      appName: "NexaFlow WhatsApp",
      graphApiBase: "https://graph.facebook.com/v25.0",
    });
    const requestInit = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(requestInit.headers).toEqual({
      Authorization: "Bearer 123456|app-secret",
    });
    expect(JSON.stringify(result)).not.toContain("app-secret");
  });

  it("surfaces Meta validation failures without leaking credentials", async () => {
    mocks.platformFindUnique.mockResolvedValue({
      metaAppId: "invalid-app",
      metaAppSecretCiphertext: "enc(app-secret)",
    });
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ error: { message: "Error validating application." } }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );

    const service = await fresh();

    await expect(service.testMetaWhatsAppApp(fetchImpl)).rejects.toMatchObject({
      statusCode: 400,
      message: "Error validating application.",
    });
  });
});
