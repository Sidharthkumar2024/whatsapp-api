import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ route: vi.fn(), sample: vi.fn(), send: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { providerRoute: { findFirst: mocks.route } }, WhatsAppProviderKey: { META: "META" }, WhatsAppSendKind: { TEMPLATE: "TEMPLATE" } }));
vi.mock("../providerRouter.service", () => ({ recordSample: mocks.sample }));
vi.mock("./providers/meta", () => ({ metaProvider: { key: "meta", sendTemplate: mocks.send } }));
import { sendWhatsAppExactMetaTemplate } from "./index";
const input = () => ({ tenantId: "tenant-a", phoneNumberId: "12345", accessToken: "synthetic-not-live", to: "919000000001", templateName: "saved_notice", languageCode: "en", bodyParams: ["Saved"], metaBillingDirect: false, beforeRequest: vi.fn(async () => {}) });
beforeEach(() => { vi.resetAllMocks(); mocks.route.mockResolvedValue(null); mocks.send.mockResolvedValue({ providerMessageId: "wamid.fixture" }); });
describe("Exact Meta path inside central provider abstraction", () => {
  it.each([{ providerKey: "GUPSHUP" }, { providerKey: "META", fallbackProviderKey: "GUPSHUP" }])("rejects incompatible routing %j without a provider call", async route => {
    mocks.route.mockResolvedValue(route); const request = input(); await expect(sendWhatsAppExactMetaTemplate(request)).rejects.toMatchObject({ statusCode: 409 }); expect(request.beforeRequest).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("uses the exact number and credential once with final authority callback and bounded abort signal", async () => {
    const request = input(); expect(await sendWhatsAppExactMetaTemplate(request)).toBe("wamid.fixture"); expect(request.beforeRequest).toHaveBeenCalledOnce();
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: request.phoneNumberId, accessToken: request.accessToken, templateName: request.templateName, languageCode: "en" }), { signal: expect.any(AbortSignal) });
    expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("does not retry or switch providers after an ambiguous external failure", async () => {
    mocks.send.mockRejectedValue(Error("fixture timeout")); await expect(sendWhatsAppExactMetaTemplate(input())).rejects.toThrow("fixture timeout"); expect(mocks.send).toHaveBeenCalledOnce();
  });
});
