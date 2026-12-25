import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendWhatsAppTemplate } from "./index";

const mocks = vi.hoisted(() => ({
  routeFindFirst: vi.fn(),
  tenantFindUnique: vi.fn(),
  prepareFee: vi.fn(),
  recordSample: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { whatsAppTemplate: { findMany: async () => [] }, providerRoute: { findFirst: mocks.routeFindFirst }, tenant: { findUnique: mocks.tenantFindUnique } },
}));
vi.mock("../templateDeliveryFee.service", () => ({ prepareTemplateDeliveryFee: mocks.prepareFee }));
vi.mock("../providerRouter.service", () => ({ recordSample: mocks.recordSample }));

const graphFetch = vi.fn();
const send = {
  tenantId: "tenant-a", phoneNumberId: "phone-a", accessToken: "customer-token",
  to: "919000000001", templateName: "appointment_confirmation", languageCode: "en_US", bodyParams: ["Asha"],
};
const deliveryFee = { templateId: "template-a", source: "MANUAL" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", graphFetch);
  mocks.routeFindFirst.mockResolvedValue(null);
  mocks.tenantFindUnique.mockResolvedValue(null);
  graphFetch.mockImplementation(() => Response.json({ messages: [{ id: "wamid.fixture" }] }));
});

afterEach(() => vi.unstubAllGlobals());

describe("template delivery fee outbound opt-in", () => {
  it.each(["MANUAL", "PUBLIC_API", "CAMPAIGN"] as const)("passes a %s token only as top-level Meta callback data", async (source) => {
    mocks.prepareFee.mockResolvedValue("signed-callback-fixture");
    await expect(sendWhatsAppTemplate({ ...send, metaBillingDirect: true, deliveryFee: { ...deliveryFee, source } }))
      .resolves.toBe("wamid.fixture");
    expect(mocks.prepareFee).toHaveBeenCalledWith({
      tenantId: send.tenantId, phoneNumberId: send.phoneNumberId, accessToken: send.accessToken,
      templateId: deliveryFee.templateId, source,
    });
    expect(mocks.routeFindFirst).not.toHaveBeenCalled();
    const [url, options] = graphFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/phone-a\/messages$/);
    expect(JSON.parse(options.body)).toMatchObject({
      type: "template", biz_opaque_callback_data: "signed-callback-fixture",
      template: { name: send.templateName, language: { code: "en_US" }, components: [{ type: "body" }] },
    });
    expect(JSON.parse(options.body).template).not.toHaveProperty("biz_opaque_callback_data");
  });

  it("omits callback data when an opted-in send does not qualify", async () => {
    await sendWhatsAppTemplate({ ...send, metaBillingDirect: true, deliveryFee });
    expect(mocks.prepareFee).toHaveBeenCalledTimes(1);
    expect(JSON.parse(graphFetch.mock.calls[0][1].body)).not.toHaveProperty("biz_opaque_callback_data");
  });

  it.each([
    { metaBillingDirect: true },
    { deliveryFee },
    { metaBillingDirect: true, deliveryFee, tenantId: undefined },
  ])("requires an explicit source, verified direct mode and tenant context (%j)", async (options) => {
    await sendWhatsAppTemplate({ ...send, ...options });
    expect(mocks.prepareFee).not.toHaveBeenCalled();
    expect(JSON.parse(graphFetch.mock.calls[0][1].body)).not.toHaveProperty("biz_opaque_callback_data");
  });

  it("keeps non-Meta template sends outside the fee path", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      providerKey: "GUPSHUP", config: JSON.stringify({ apiKey: "fixture", appName: "fixture", source: "919000000002" }),
    });
    graphFetch.mockResolvedValue(Response.json({ status: "submitted", messageId: "gup.fixture" }));
    await expect(sendWhatsAppTemplate({ ...send, metaBillingDirect: false, deliveryFee })).resolves.toBe("gup.fixture");
    expect(mocks.prepareFee).not.toHaveBeenCalled();
    const [url, options] = graphFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/template\/msg$/);
    expect(new URLSearchParams(options.body).has("biz_opaque_callback_data")).toBe(false);
  });

  it("does not send or record a provider failure if fee preparation fails", async () => {
    mocks.prepareFee.mockRejectedValue(new Error("Fixture fee lookup unavailable"));
    await expect(sendWhatsAppTemplate({ ...send, metaBillingDirect: true, deliveryFee }))
      .rejects.toThrow("Fixture fee lookup unavailable");
    expect(graphFetch).not.toHaveBeenCalled();
    expect(mocks.recordSample).not.toHaveBeenCalled();
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("../channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
