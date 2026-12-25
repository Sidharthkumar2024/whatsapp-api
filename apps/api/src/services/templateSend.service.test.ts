import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendTemplateToPhone } from "./templateSend.service";

const mocks = vi.hoisted(() => ({ findTemplates: vi.fn(), upsertContact: vi.fn(), send: vi.fn(), config: vi.fn(), billing: vi.fn(), afford: vi.fn(), throttle: vi.fn(), record: vi.fn(), debit: vi.fn(), outbound: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  whatsAppTemplate: { findMany: mocks.findTemplates },
  contact: { upsert: mocks.upsertContact },
} }));
vi.mock("./whatsapp", () => ({ sendWhatsAppTemplate: mocks.send }));
vi.mock("./conversationSend.service", () => ({ getTenantWabaConfig: mocks.config }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: mocks.throttle, recordSend: mocks.record }));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: mocks.afford, debitMessage: mocks.debit }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: mocks.billing }));
vi.mock("./whatsappConversation.service", () => ({ recordOutboundWhatsAppMessage: mocks.outbound }));
vi.mock("./compliance.service", () => ({ ComplianceScope: { TEMPLATE: "TEMPLATE" }, assertComplianceAllowed: vi.fn(async () => undefined) }));

const sendArgs = {
  tenantId: "workspace-a", phoneNumber: "+919000000001", templateName: "store_notice", languageCode: "en_US",
};

beforeEach(() => vi.resetAllMocks());

describe("body-only template sends", () => {
  it.each(["LOCATION", "GIF"])("rejects a %s header on the exact template language before any mutation", async (headerType) => {
    mocks.findTemplates.mockResolvedValue([
      { id: "fallback", language: "en", bodyText: "Store notice", status: "APPROVED", headerType: "NONE" },
      { id: "exact", language: "en_US", bodyText: "Store notice", status: "APPROVED", headerType },
    ]);

    await expect(sendTemplateToPhone(sendArgs)).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/require/i) });
    expect(mocks.findTemplates).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: "workspace-a", name: "store_notice", language: { in: ["en_US", "en"] },
    } }));
    expect(mocks.upsertContact).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  const prepare = () => {
    mocks.findTemplates.mockResolvedValue([{ id: "exact", language: "en_US", bodyText: "Store notice", status: "APPROVED", headerType: "NONE" }]);
    mocks.upsertContact.mockResolvedValue({ id: "contact", optedOut: false });
    mocks.config.mockResolvedValue({ phoneNumberId: "phone", accessToken: "fixture" });
    mocks.billing.mockResolvedValue({ billingMode: "DIRECT_META" });
    mocks.send.mockResolvedValue("provider-message");
    mocks.outbound.mockResolvedValue({ id: "message", conversationId: "conversation" });
  };
  it("stops a worker whose integration lost access after preparation without a provider write or ledger debit", async () => {
    prepare();
    const beforeSend = vi.fn(async () => { throw new Error("Connector removed from current plan"); });
    await expect(sendTemplateToPhone({ ...sendArgs, beforeSend })).rejects.toThrow("Connector removed");
    expect(mocks.throttle).toHaveBeenCalledOnce();
    expect(beforeSend).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.debit).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.outbound).not.toHaveBeenCalled();
  });
  it("keeps the ordinary WhatsApp template send and acceptance accounting unchanged", async () => {
    prepare();
    await expect(sendTemplateToPhone(sendArgs)).resolves.toMatchObject({ messageId: "message", metaMessageId: "provider-message" });
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.record).toHaveBeenCalledOnce();
    expect(mocks.debit).toHaveBeenCalledWith("workspace-a", "provider-message", expect.objectContaining({ billingMode: "DIRECT_META" }));
  });

  it("refuses a template Meta has not approved, before any mutation", async () => {
    prepare();
    mocks.findTemplates.mockResolvedValue([{ id: "exact", language: "en_US", bodyText: "Store notice", headerType: "NONE", status: "SUBMITTED" }]);
    await expect(sendTemplateToPhone(sendArgs)).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/not approved/) });
    expect(mocks.upsertContact).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
