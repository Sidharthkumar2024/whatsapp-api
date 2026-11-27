import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptToken } from "../../lib/tokenCrypto";
import { sendWhatsAppTemplate } from "./index";
import { canUseNativeGifTemplates, getNativeGifSender } from "./metaMarketingMessages";
import { metaProvider } from "./providers/meta";

const mocks = vi.hoisted(() => ({
  findTenant: vi.fn(),
  findProviderRoute: vi.fn(),
  recordSample: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findUnique: mocks.findTenant }, providerRoute: { findFirst: mocks.findProviderRoute } },
  WhatsAppProviderKey: { META: "META", GUPSHUP: "GUPSHUP", DIALOG_360: "DIALOG_360", TWILIO: "TWILIO", HAPTIK: "HAPTIK" },
  WhatsAppSendKind: { TEMPLATE: "TEMPLATE" },
}));
vi.mock("../providerRouter.service", () => ({ recordSample: mocks.recordSample }));

const fetchMeta = vi.fn<typeof fetch>();
const sender = { phoneNumberId: "123", accessToken: "primary-token" };
const tenant = { metaBusinessId: "meta-direct:v1:456", wabaId: "789", wabaPhoneNumber: sender.phoneNumberId };
const gif = { type: "gif", gif: { link: "https://example.com/clip.mp4" } };
const templateArgs = {
  ...sender,
  tenantId: "tenant-1",
  to: "919999999999",
  templateName: "spring_sale",
  languageCode: "en_US",
  bodyParams: ["Asha"],
  extraComponents: [{ type: "header", parameters: [gif] }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMeta.mockReset());
  vi.stubEnv("META_NATIVE_GIF_ENABLED", "true");
  mocks.findTenant.mockResolvedValue({ ...tenant, wabaAccessToken: encryptToken(sender.accessToken) });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("native GIF template transport", () => {
  it("keeps the default off and rejects a GIF without enrollment proof before sending", async () => {
    vi.stubEnv("META_NATIVE_GIF_ENABLED", undefined);
    await expect(canUseNativeGifTemplates(templateArgs.tenantId)).resolves.toBe(false);
    await expect(sendWhatsAppTemplate(templateArgs)).rejects.toThrow(/enrolled in Meta Marketing Messages/);
    await expect(metaProvider.sendTemplate(templateArgs)).rejects.toThrow(/enrolled in Meta Marketing Messages/);
    expect(fetchMeta).not.toHaveBeenCalled();
    expect(mocks.findTenant).not.toHaveBeenCalled();
  });

  it.each(["marketing_messages_onboarding_status", "marketing_messages_lite_api_status"])("requires ONBOARDED on the verified WABA via %s", async (field) => {
    fetchMeta.mockResolvedValueOnce(Response.json({ id: tenant.wabaId, [field]: "ONBOARDED" }));
    await expect(canUseNativeGifTemplates(templateArgs.tenantId, sender)).resolves.toBe(true);
    expect(fetchMeta).toHaveBeenCalledWith(expect.stringMatching(/\/789\?fields=/), expect.objectContaining({
      headers: { Authorization: `Bearer ${sender.accessToken}` }, redirect: "error",
    }));
    expect(mocks.findTenant).toHaveBeenCalledWith(expect.objectContaining({ where: { id: templateArgs.tenantId } }));
  });

  it("fails closed for another sender, a legacy connection, unavailable Meta, or mismatched WABA", async () => {
    await expect(canUseNativeGifTemplates(templateArgs.tenantId, { ...sender, phoneNumberId: "other" })).resolves.toBe(false);
    mocks.findTenant.mockResolvedValueOnce({ ...tenant, metaBusinessId: "456", wabaAccessToken: sender.accessToken });
    await expect(canUseNativeGifTemplates(templateArgs.tenantId)).resolves.toBe(false);
    expect(fetchMeta).not.toHaveBeenCalled();

    fetchMeta.mockRejectedValueOnce(new Error("unavailable"));
    fetchMeta.mockResolvedValueOnce(Response.json({ id: "other", marketing_messages_onboarding_status: "ONBOARDED" }));
    fetchMeta.mockResolvedValueOnce(Response.json({ id: tenant.wabaId, marketing_messages_onboarding_status: "ELIGIBLE" }));
    for (let check = 0; check < 3; check++) {
      await expect(canUseNativeGifTemplates(templateArgs.tenantId)).resolves.toBe(false);
    }
  });

  it("uses the strict Marketing Messages endpoint with the original components and never falls back", async () => {
    fetchMeta.mockResolvedValueOnce(Response.json({ id: tenant.wabaId, marketing_messages_onboarding_status: "ONBOARDED" }));
    const marketingMessages = await getNativeGifSender(templateArgs.tenantId, sender);
    expect(marketingMessages).not.toBeNull();
    await expect(sendWhatsAppTemplate({ ...templateArgs, tenantId: "other", marketingMessages })).rejects.toThrow(/enrolled/);

    fetchMeta.mockResolvedValueOnce(Response.json({ messages: [{ id: "wamid.gif" }] }));
    await expect(sendWhatsAppTemplate({ ...templateArgs, marketingMessages })).resolves.toBe("wamid.gif");
    const [url, init] = fetchMeta.mock.calls[1];
    expect(url).toMatch(/\/123\/marketing_messages$/);
    expect(JSON.parse(String(init?.body))).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      product_policy: "STRICT",
      to: templateArgs.to,
      type: "template",
      template: {
        name: templateArgs.templateName,
        language: { code: templateArgs.languageCode },
        components: [{ type: "body", parameters: [{ type: "text", text: "Asha" }] }, ...templateArgs.extraComponents],
      },
    });

    fetchMeta.mockResolvedValueOnce(Response.json({ error: { message: "Meta rejected the GIF" } }, { status: 503 }));
    await expect(sendWhatsAppTemplate({ ...templateArgs, marketingMessages })).rejects.toThrow("Meta rejected the GIF");
    expect(fetchMeta).toHaveBeenCalledTimes(3);
    expect(mocks.findProviderRoute).not.toHaveBeenCalled();
  });

  it("keeps ordinary video templates on Cloud API", async () => {
    fetchMeta.mockResolvedValueOnce(Response.json({ messages: [{ id: "wamid.video" }] }));
    await expect(metaProvider.sendTemplate({ ...templateArgs, extraComponents: [{ type: "header", parameters: [{ type: "video", video: { link: gif.gif.link } }] }] })).resolves.toEqual({ providerMessageId: "wamid.video" });
    expect(fetchMeta.mock.calls[0][0]).toMatch(/\/123\/messages$/);
    expect(JSON.parse(String(fetchMeta.mock.calls[0][1]?.body))).not.toHaveProperty("product_policy");
  });
});

// Existing transport/config fixtures model an enabled rollout.
vi.mock("../channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true) }));
