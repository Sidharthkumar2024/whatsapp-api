import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordOutboundWhatsAppMessage } from "./whatsappConversation.service";

const tx = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn() },
  contact: { findFirst: vi.fn() },
  wabaNumber: { findFirst: vi.fn() },
  conversation: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  message: { create: vi.fn() },
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: { $transaction: (work: (client: typeof tx) => unknown) => work(tx) },
}));

const scope = { tenantId: "tenant-a", contactId: "contact-a", channel: "WHATSAPP", isActive: true };
const input = {
  tenantId: scope.tenantId,
  contactId: scope.contactId,
  phoneNumberId: "primary-phone",
  metaMessageId: "wamid.primary-send",
  content: "Primary reply",
};
const primaryThread = { ...scope, id: "primary-thread", wabaNumberId: "primary-number" };
const legacyThread = { ...scope, id: "legacy-thread", wabaNumberId: null };
const otherThreads = [
  { ...scope, id: "secondary-thread", wabaNumberId: "secondary-number" },
  { ...scope, id: "instagram-thread", channel: "INSTAGRAM", wabaNumberId: null },
  { ...scope, id: "foreign-thread", tenantId: "tenant-b", wabaNumberId: "primary-number" },
];
type Thread = typeof primaryThread | typeof legacyThread | (typeof otherThreads)[number];

function matchThreads(threads: Thread[]) {
  tx.conversation.findFirst.mockImplementation(async ({ where }) =>
    threads.find((thread) => Object.entries(where).every(([key, value]) =>
      thread[key as keyof Thread] === value,
    )) ?? null,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  tx.tenant.findUnique.mockResolvedValue({ wabaPhoneNumber: input.phoneNumberId });
  tx.contact.findFirst.mockResolvedValue({ id: scope.contactId });
  tx.wabaNumber.findFirst.mockResolvedValue({ id: primaryThread.wabaNumberId });
  tx.conversation.create.mockResolvedValue({ id: "new-primary-thread" });
  tx.conversation.update.mockImplementation(async ({ where }) => ({ id: where.id }));
  tx.message.create.mockImplementation(async ({ data }) => ({ id: "message-a", conversationId: data.conversationId }));
});

describe("outbound WhatsApp thread matching", () => {
  it("logs to the exact primary thread even when the same contact has a secondary thread", async () => {
    matchThreads([...otherThreads, legacyThread, primaryThread]);

    await expect(recordOutboundWhatsAppMessage(input)).resolves.toMatchObject({ conversationId: primaryThread.id });

    expect(tx.wabaNumber.findFirst).toHaveBeenCalledWith({
      where: { tenantId: input.tenantId, phoneNumberId: input.phoneNumberId },
      select: { id: true },
    });
    expect(tx.conversation.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.conversation.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...scope, id: primaryThread.id, wabaNumberId: primaryThread.wabaNumberId },
      data: { wabaNumberId: primaryThread.wabaNumberId, lastMessageAt: expect.any(Date), lastOutboundAt: expect.any(Date) },
    }));
    expect(tx.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        conversationId: primaryThread.id,
        direction: "OUTBOUND",
        status: "SENT",
        content: input.content,
        metaMessageId: input.metaMessageId,
      }),
    }));
  });

  it("backfills only the primary's unbound WhatsApp thread and retains the template association", async () => {
    matchThreads([...otherThreads, legacyThread]);

    await expect(recordOutboundWhatsAppMessage({ ...input, templateId: "template-a" }))
      .resolves.toMatchObject({ conversationId: legacyThread.id });

    expect(tx.conversation.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { ...scope, id: legacyThread.id, wabaNumberId: null },
      data: expect.objectContaining({ wabaNumberId: primaryThread.wabaNumberId }),
    }));
    expect(tx.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ conversationId: legacyThread.id, templateId: "template-a" }),
    }));
  });

  it("creates a bound thread when no active WhatsApp thread matches the sending number", async () => {
    matchThreads(otherThreads);

    await expect(recordOutboundWhatsAppMessage(input)).resolves.toMatchObject({ conversationId: "new-primary-thread" });

    expect(tx.conversation.update).not.toHaveBeenCalled();
    expect(tx.conversation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ...scope, wabaNumberId: primaryThread.wabaNumberId }),
    }));
  });

  it("allows an unmirrored legacy primary and prevents an old sender from claiming its fallback", async () => {
    matchThreads([...otherThreads, legacyThread]);
    tx.wabaNumber.findFirst.mockResolvedValueOnce(null);
    await expect(recordOutboundWhatsAppMessage(input)).resolves.toMatchObject({ conversationId: legacyThread.id });

    tx.tenant.findUnique.mockResolvedValue({ wabaPhoneNumber: "new-primary-phone" });
    await expect(recordOutboundWhatsAppMessage(input)).resolves.toMatchObject({ conversationId: "new-primary-thread" });
    expect(tx.conversation.update).toHaveBeenCalledTimes(1);
    expect(tx.conversation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ...scope, wabaNumberId: primaryThread.wabaNumberId }),
    }));

    tx.wabaNumber.findFirst.mockResolvedValueOnce(null);
    await expect(recordOutboundWhatsAppMessage(input)).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.message.create).toHaveBeenCalledTimes(2);
  });
});
