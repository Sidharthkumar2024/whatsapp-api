import { beforeEach, describe, expect, it, vi } from "vitest";

// Unit-tests the form send pipeline: publish/opt-out guards, that the
// correlation row is created BEFORE the provider send, and that a provider
// failure cleans up the pending row. All collaborators are mocked.

const mocks = vi.hoisted(() => ({
  formFindFirst: vi.fn(),
  contactFindFirst: vi.fn(),
  conversationFindFirst: vi.fn(),
  conversationCreate: vi.fn(),
  conversationUpdate: vi.fn(),
  responseCreate: vi.fn(),
  responseUpdate: vi.fn(),
  responseDelete: vi.fn(),
  messageCreate: vi.fn(),
  sendWhatsAppFlow: vi.fn(),
  assertCanAffordMessage: vi.fn(),
  debitMessage: vi.fn(),
  assertCanSend: vi.fn(),
  recordSend: vi.fn(),
  resolveSendIdentity: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: vi.fn().mockResolvedValue(null) },
    whatsAppForm: { findFirst: mocks.formFindFirst },
    contact: { findFirst: mocks.contactFindFirst },
    conversation: {
      findFirst: mocks.conversationFindFirst,
      create: mocks.conversationCreate,
      update: mocks.conversationUpdate,
    },
    whatsAppFormResponse: {
      create: mocks.responseCreate,
      update: mocks.responseUpdate,
      delete: mocks.responseDelete,
    },
    message: { create: mocks.messageCreate },
  },
}));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppFlow: mocks.sendWhatsAppFlow }));
vi.mock("./sendThrottle.service", () => ({
  assertCanSend: mocks.assertCanSend,
  recordSend: mocks.recordSend,
}));
vi.mock("./billing.service", () => ({
  assertCanAffordMessage: mocks.assertCanAffordMessage,
  debitMessage: mocks.debitMessage,
}));
vi.mock("./wabaNumber.service", () => ({ resolveSendIdentity: mocks.resolveSendIdentity }));

import { sendFormMessage } from "./whatsappFormSend.service";

const PUBLISHED_FORM = {
  id: "form1",
  tenantId: "t1",
  name: "Booking",
  description: "Book a slot",
  status: "PUBLISHED",
  metaFlowId: "MFLOW1",
};

beforeEach(() => {
  Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
  mocks.resolveSendIdentity.mockResolvedValue({ phoneNumberId: "PN1", accessToken: "tok" });
  mocks.responseCreate.mockResolvedValue({ id: "resp1" });
  mocks.messageCreate.mockResolvedValue({ id: "msg1" });
  mocks.conversationCreate.mockResolvedValue({ id: "conv1", wabaNumberId: null });
  mocks.sendWhatsAppFlow.mockResolvedValue("wamid.flow");
});

describe("sendFormMessage", () => {
  it("blocks an interactive form when the chat's WhatsApp reply window is expired", async () => {
    mocks.formFindFirst.mockResolvedValue(PUBLISHED_FORM);
    mocks.conversationFindFirst.mockResolvedValue({
      id: "conv1",
      wabaNumberId: "number2",
      lastInboundAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      contact: { id: "c1", phoneNumber: "+15550001111", optedOut: false },
    });
    await expect(sendFormMessage({ tenantId: "t1", formId: "form1", conversationId: "conv1" })).rejects.toThrow(/window has expired/i);
    expect(mocks.conversationFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "conv1", tenantId: "t1", channel: "WHATSAPP" } }));
    expect(mocks.sendWhatsAppFlow).not.toHaveBeenCalled();
    expect(mocks.responseCreate).not.toHaveBeenCalled();
  });

  it("rejects a draft / unpublished form", async () => {
    mocks.formFindFirst.mockResolvedValue({ ...PUBLISHED_FORM, status: "DRAFT" });
    await expect(
      sendFormMessage({ tenantId: "t1", formId: "form1", phoneNumber: "+15550001111" }),
    ).rejects.toThrow(/not published/i);
    expect(mocks.sendWhatsAppFlow).not.toHaveBeenCalled();
  });

  it("rejects a published form without a metaFlowId", async () => {
    mocks.formFindFirst.mockResolvedValue({ ...PUBLISHED_FORM, metaFlowId: null });
    await expect(
      sendFormMessage({ tenantId: "t1", formId: "form1", phoneNumber: "+15550001111" }),
    ).rejects.toThrow(/not published/i);
  });

  it("rejects an opted-out contact", async () => {
    mocks.formFindFirst.mockResolvedValue(PUBLISHED_FORM);
    mocks.contactFindFirst.mockResolvedValue({
      id: "c1",
      phoneNumber: "+15550001111",
      optedOut: true,
    });
    await expect(
      sendFormMessage({ tenantId: "t1", formId: "form1", contactId: "c1" }),
    ).rejects.toThrow(/opted out/i);
    expect(mocks.responseCreate).not.toHaveBeenCalled();
  });

  it("opens a multi-screen form on its saved first screen", async () => {
    mocks.formFindFirst.mockResolvedValue({ ...PUBLISHED_FORM, questions: { screens: [{ id: "BOOKING", title: "Booking", questions: [] }] } });
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", phoneNumber: "+15550001111", optedOut: false });
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv1", wabaNumberId: null, lastInboundAt: new Date() });
    await sendFormMessage({ tenantId: "t1", formId: "form1", contactId: "c1" });
    expect(mocks.sendWhatsAppFlow).toHaveBeenCalledWith(expect.objectContaining({ screenId: "BOOKING", flowId: "MFLOW1" }));
  });

  it("creates the correlation row before sending, then persists the message", async () => {
    mocks.formFindFirst.mockResolvedValue(PUBLISHED_FORM);
    mocks.contactFindFirst.mockResolvedValue({
      id: "c1",
      phoneNumber: "+15550001111",
      optedOut: false,
    });
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv1", wabaNumberId: null, lastInboundAt: new Date() });

    const order: string[] = [];
    mocks.responseCreate.mockImplementation(async () => {
      order.push("createRow");
      return { id: "resp1" };
    });
    mocks.sendWhatsAppFlow.mockImplementation(async () => {
      order.push("send");
      return "wamid.flow";
    });

    const result = await sendFormMessage({ tenantId: "t1", formId: "form1", contactId: "c1" });

    expect(order).toEqual(["createRow", "send"]);
    expect(result).toMatchObject({ responseId: "resp1", conversationId: "conv1" });
    // token is opaque + non-empty
    expect(result.flowToken).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(mocks.responseUpdate).toHaveBeenCalledWith({
      where: { id: "resp1" },
      data: { metaMessageId: "wamid.flow" },
    });
    expect(mocks.debitMessage).toHaveBeenCalled();
  });

  it("deletes the pending row when the provider send fails", async () => {
    mocks.formFindFirst.mockResolvedValue(PUBLISHED_FORM);
    mocks.contactFindFirst.mockResolvedValue({
      id: "c1",
      phoneNumber: "+15550001111",
      optedOut: false,
    });
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv1", wabaNumberId: null, lastInboundAt: new Date() });
    mocks.responseDelete.mockResolvedValue({});
    mocks.sendWhatsAppFlow.mockRejectedValue(new Error("Meta 400"));

    await expect(
      sendFormMessage({ tenantId: "t1", formId: "form1", contactId: "c1" }),
    ).rejects.toThrow("Meta 400");
    expect(mocks.responseDelete).toHaveBeenCalledWith({ where: { id: "resp1" } });
    expect(mocks.debitMessage).not.toHaveBeenCalled();
  });
});
