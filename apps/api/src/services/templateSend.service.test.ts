import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendTemplateToPhone } from "./templateSend.service";

const mocks = vi.hoisted(() => ({ findTemplates: vi.fn(), upsertContact: vi.fn(), send: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  whatsAppTemplate: { findMany: mocks.findTemplates },
  contact: { upsert: mocks.upsertContact },
} }));
vi.mock("./whatsapp", () => ({ sendWhatsAppTemplate: mocks.send }));
vi.mock("./conversationSend.service", () => ({}));
vi.mock("./sendThrottle.service", () => ({}));
vi.mock("./billing.service", () => ({}));
vi.mock("./whatsapp/metaBilling", () => ({}));
vi.mock("./whatsappConversation.service", () => ({}));
vi.mock("./compliance.service", () => ({}));

const sendArgs = {
  tenantId: "workspace-a", phoneNumber: "+919000000001", templateName: "store_notice", languageCode: "en_US",
};

beforeEach(() => vi.resetAllMocks());

describe("body-only template sends", () => {
  it.each(["LOCATION", "GIF"])("rejects a %s header on the exact template language before any mutation", async (headerType) => {
    mocks.findTemplates.mockResolvedValue([
      { id: "fallback", language: "en", bodyText: "Store notice", headerType: "NONE" },
      { id: "exact", language: "en_US", bodyText: "Store notice", headerType },
    ]);

    await expect(sendTemplateToPhone(sendArgs)).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/require/i) });
    expect(mocks.findTemplates).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: "workspace-a", name: "store_notice", language: { in: ["en_US", "en"] },
    } }));
    expect(mocks.upsertContact).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
