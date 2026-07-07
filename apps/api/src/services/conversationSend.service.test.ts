import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  convFindFirst: vi.fn(),
  convUpdate: vi.fn(),
  msgCreate: vi.fn(),
  sendWhatsAppText: vi.fn(),
  assertCanSend: vi.fn(),
  recordSend: vi.fn(),
  assertCanAffordMessage: vi.fn(),
  debitMessage: vi.fn(),
  enforceCompliance: vi.fn(),
  decryptTokenIfNeeded: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      tenant: { findUnique: mocks.tenantFindUnique },
      conversation: {
        findFirst: mocks.convFindFirst,
        update: mocks.convUpdate,
      },
      message: { create: mocks.msgCreate },
    },
  };
});
vi.mock("./whatsapp.service", () => ({ sendWhatsAppText: mocks.sendWhatsAppText }));
vi.mock("./sendThrottle.service", () => ({
  assertCanSend: mocks.assertCanSend,
  recordSend: mocks.recordSend,
}));
vi.mock("./billing.service", () => ({
  assertCanAffordMessage: mocks.assertCanAffordMessage,
  debitMessage: mocks.debitMessage,
}));
vi.mock("./compliance.service", () => ({
  ComplianceScope: { REPLY: "REPLY" },
  enforceCompliance: mocks.enforceCompliance,
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: mocks.decryptTokenIfNeeded }));

import { sendConversationReply } from "./conversationSend.service";

function happyPath() {
  mocks.convFindFirst.mockResolvedValue({
    id: "c1",
    contactId: "ct1",
    agentId: null,
    channel: "WHATSAPP",
    firstResponseSeconds: null,
    lastInboundAt: null,
    contact: { id: "ct1", phoneNumber: "+15551234567", optedOut: false },
  });
  mocks.tenantFindUnique.mockResolvedValue({
    id: "t1",
    wabaPhoneNumber: "PNID",
    wabaAccessToken: "enc",
  });
  mocks.decryptTokenIfNeeded.mockReturnValue("decrypted");
  mocks.sendWhatsAppText.mockResolvedValue("wamid.123");
  mocks.msgCreate.mockResolvedValue({ id: "m1", createdAt: new Date("2026-06-25T00:00:00Z") });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sendConversationReply", () => {
  it("runs the full pipeline and returns the message + metaMessageId", async () => {
    happyPath();
    const res = await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "hello",
      actorUserId: "u1",
    });
    expect(mocks.enforceCompliance).toHaveBeenCalledOnce();
    expect(mocks.assertCanAffordMessage).toHaveBeenCalledWith("t1");
    expect(mocks.assertCanSend).toHaveBeenCalledWith("t1", { phoneNumberId: "PNID" });
    // phone number is sent without the leading "+"
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(
      expect.objectContaining({ to: "15551234567", body: "hello", phoneNumberId: "PNID" }),
    );
    expect(mocks.recordSend).toHaveBeenCalledOnce();
    expect(mocks.debitMessage).toHaveBeenCalledWith("t1", "wamid.123", expect.any(Object));
    expect(res.metaMessageId).toBe("wamid.123");
    expect(res.message.id).toBe("m1");
  });

  it("skips compliance when enforceComplianceCheck=false", async () => {
    happyPath();
    await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "hi",
      enforceComplianceCheck: false,
    });
    expect(mocks.enforceCompliance).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppText).toHaveBeenCalledOnce();
  });

  it("404s when the conversation is missing", async () => {
    mocks.convFindFirst.mockResolvedValue(null);
    await expect(
      sendConversationReply({ tenantId: "t1", conversationId: "x", body: "hi" }),
    ).rejects.toThrow(/not found/i);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("rejects when the contact has opted out", async () => {
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      contact: { id: "ct1", phoneNumber: "+1", optedOut: true },
    });
    await expect(
      sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hi" }),
    ).rejects.toThrow(/opted out/i);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("persists a WEBCHAT reply without a WhatsApp send or wallet debit", async () => {
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "WEBCHAT",
      contact: { id: "ct1", phoneNumber: "webchat:sess-9", optedOut: false },
    });
    const out = await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "reply on web chat",
    });
    expect(out.message).toBeDefined();
    expect(out.metaMessageId).toBe("");
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.debitMessage).not.toHaveBeenCalled();
    expect(mocks.assertCanSend).not.toHaveBeenCalled();
  });

  it("rejects when WhatsApp is not configured", async () => {
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "WHATSAPP",
      contact: { id: "ct1", phoneNumber: "+1", optedOut: false },
    });
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1", wabaPhoneNumber: null, wabaAccessToken: null });
    await expect(
      sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hi" }),
    ).rejects.toThrow(/not configured/i);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });
});
