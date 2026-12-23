import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MessageDirection, MessageStatus } from "@nexaflow/shared";
import { Prisma } from "@nexaflow/db";
import { createInboundMessageOnce } from "./whatsappWebhook.service";

const { mocks, tx } = vi.hoisted(() => {
  const mocks = {
    messageFindUnique: vi.fn(),
    messageCreate: vi.fn(),
    conversationFindUnique: vi.fn(),
    conversationFindFirst: vi.fn(),
    conversationUpdate: vi.fn(),
    contactUpdateMany: vi.fn(),
    transaction: vi.fn(),
  };
  const tx = {
    message: { findUnique: mocks.messageFindUnique, create: mocks.messageCreate },
    conversation: {
      findUnique: mocks.conversationFindUnique,
      findFirst: mocks.conversationFindFirst,
      update: mocks.conversationUpdate,
    },
    contact: { updateMany: mocks.contactUpdateMany },
  };
  return { mocks, tx };
});

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: { ...tx, $transaction: mocks.transaction },
}));

describe("whatsappWebhook.service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("verifies a valid Meta signature using the raw request body", async () => {
    const { verifyMetaSignature } = await import("./whatsappWebhook.service");
    const rawBody = Buffer.from(JSON.stringify({ object: "whatsapp_business_account" }));
    const secret = "test_meta_secret";
    const signature =
      "sha256=" +
      crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

    expect(
      verifyMetaSignature(rawBody, signature, {
        secret,
        nodeEnv: "production",
      }),
    ).toBe(true);
  });

  it("rejects missing or invalid signatures when the secret is configured", async () => {
    const { verifyMetaSignature } = await import("./whatsappWebhook.service");
    const rawBody = Buffer.from("{}");

    expect(
      verifyMetaSignature(rawBody, undefined, {
        secret: "test_meta_secret",
        nodeEnv: "production",
      }),
    ).toBe(false);
    expect(
      verifyMetaSignature(rawBody, "sha256=bad", {
        secret: "test_meta_secret",
        nodeEnv: "production",
      }),
    ).toBe(false);
  });

  it("allows local dev without a real Meta secret but fails closed in production", async () => {
    const { verifyMetaSignature } = await import("./whatsappWebhook.service");
    const rawBody = Buffer.from("{}");

    expect(
      verifyMetaSignature(rawBody, undefined, {
        secret: "your_meta_app_secret",
        nodeEnv: "development",
      }),
    ).toBe(true);
    expect(
      verifyMetaSignature(rawBody, undefined, {
        secret: "your_meta_app_secret",
        nodeEnv: "production",
      }),
    ).toBe(false);
  });

  it("detects already-processed Meta message ids before side effects", async () => {
    mocks.messageFindUnique.mockResolvedValue({ id: "msg_existing" });

    const { hasProcessedMetaMessage } = await import(
      "./whatsappWebhook.service"
    );

    await expect(hasProcessedMetaMessage("wamid.123")).resolves.toBe(true);
    expect(mocks.messageFindUnique).toHaveBeenCalledWith({
      where: { metaMessageId: "wamid.123" },
      select: { id: true },
    });
  });

  it("creates only one inbound message when Meta replays the same provider id", async () => {
    mocks.messageCreate
      .mockResolvedValueOnce({ id: "msg_1" })
      .mockRejectedValueOnce({ code: "P2002" });

    await expect(
      createInboundMessageOnce({
        conversationId: "convo_1",
        content: "hello",
        metaMessageId: "wamid.123",
      }),
    ).resolves.toEqual({ id: "msg_1" });
    await expect(
      createInboundMessageOnce({
        conversationId: "convo_1",
        content: "hello",
        metaMessageId: "wamid.123",
      }),
    ).resolves.toBeNull();

    expect(mocks.messageCreate).toHaveBeenCalledTimes(2);
    expect(mocks.messageCreate).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        conversationId: "convo_1",
        direction: MessageDirection.INBOUND,
        status: MessageStatus.DELIVERED,
        content: "hello",
        metaMessageId: "wamid.123",
      }),
    });
  });
});

describe("first accepted inbound WhatsApp message", () => {
  const whatsappScope = { tenantId: "tenant-a", contactId: "contact-a", phoneNumberId: "phone-a" };
  const input = { conversationId: "thread-a", content: "Hello", metaMessageId: "wamid.123", whatsappScope };
  const thread = {
    contact: { optedOut: false },
    tenant: { wabaPhoneNumber: whatsappScope.phoneNumberId },
    wabaNumber: { tenantId: whatsappScope.tenantId, phoneNumberId: whatsappScope.phoneNumberId },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation((work) => work(tx));
    mocks.conversationFindUnique.mockResolvedValue(thread);
    mocks.conversationFindFirst.mockResolvedValue(null);
    mocks.messageCreate.mockResolvedValue({ id: "new-message" });
  });

  it("recognizes the first inbound across all threads for the primary, including legacy history", async () => {
    await expect(createInboundMessageOnce(input)).resolves.toEqual({ id: "new-message", isFirstMessage: true });
    expect(mocks.messageCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ inboxHumanReply: false }) });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.conversationFindUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: input.conversationId,
        tenantId: whatsappScope.tenantId,
        contactId: whatsappScope.contactId,
        channel: "WHATSAPP",
        contact: { tenantId: whatsappScope.tenantId },
      },
    }));
    expect(mocks.conversationFindFirst).toHaveBeenCalledWith({
      where: {
        tenantId: whatsappScope.tenantId,
        contactId: whatsappScope.contactId,
        channel: "WHATSAPP",
        OR: [{ wabaNumber: thread.wabaNumber }, { wabaNumberId: null }],
        messages: { some: { direction: MessageDirection.INBOUND } },
      },
      select: { id: true },
    });
  });

  it("rejects a first-message claim when any closed or open thread has prior inbound", async () => {
    mocks.conversationFindFirst.mockResolvedValue({ id: "closed-thread" });
    await expect(createInboundMessageOnce(input)).resolves.toMatchObject({ isFirstMessage: false });
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
  });

  it("looks up only the actual receiving secondary and rejects a misrouted thread", async () => {
    mocks.conversationFindUnique.mockResolvedValue({ ...thread, tenant: { wabaPhoneNumber: "different-primary" } });
    await expect(createInboundMessageOnce(input)).resolves.toMatchObject({ isFirstMessage: true });
    expect(mocks.conversationFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: [{ wabaNumber: thread.wabaNumber }] }),
    }));

    mocks.conversationFindUnique.mockResolvedValue({ ...thread, wabaNumber: { ...thread.wabaNumber, phoneNumberId: "wrong-phone" } });
    await expect(createInboundMessageOnce(input)).resolves.toBeNull();
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
  });

  it("returns only the serialization winner as first and discards replay", async () => {
    mocks.transaction.mockImplementationOnce(async (work) => {
      await work(tx);
      throw new Prisma.PrismaClientKnownRequestError("serialization conflict", { code: "P2034", clientVersion: "test" });
    });
    mocks.conversationFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "winning-thread" });
    await expect(createInboundMessageOnce(input)).resolves.toMatchObject({ isFirstMessage: false });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);

    mocks.messageCreate.mockRejectedValueOnce({ code: "P2002" });
    await expect(createInboundMessageOnce(input)).resolves.toBeNull();
  });

  it("persists STOP and closes its thread atomically without marking it first", async () => {
    const optOut = { tenantId: whatsappScope.tenantId, contactId: whatsappScope.contactId };
    const stop = { ...input, optOut, content: "STOP" };
    await expect(createInboundMessageOnce(stop)).resolves.toMatchObject({ isFirstMessage: false });
    expect(mocks.conversationFindFirst).not.toHaveBeenCalled();
    expect(mocks.contactUpdateMany).toHaveBeenCalledWith({
      where: { id: optOut.contactId, tenantId: optOut.tenantId, optedOut: false },
      data: { optedOut: true, optedOutAt: expect.any(Date) },
    });
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: input.conversationId, tenantId: optOut.tenantId, contactId: optOut.contactId },
      data: { isActive: false },
    });

    mocks.messageCreate.mockRejectedValueOnce({ code: "P2002" });
    await expect(createInboundMessageOnce(stop)).resolves.toBeNull();
    expect(mocks.contactUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.conversationUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps a message received after opt-out without awarding the trigger", async () => {
    mocks.conversationFindUnique.mockResolvedValue({ ...thread, contact: { optedOut: true } });
    await expect(createInboundMessageOnce(input)).resolves.toMatchObject({ isFirstMessage: false });
    expect(mocks.conversationFindFirst).not.toHaveBeenCalled();
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
  });

  it("commits explicit opt-in with the message using only its verified tenant and contact", async () => {
    mocks.contactUpdateMany.mockResolvedValue({ count: 1 });
    mocks.messageCreate.mockResolvedValue({ id: "new-message", createdAt: new Date("2026-12-10T00:00:00Z") });
    await expect(createInboundMessageOnce({ ...input, optInSource: "replied_start" })).resolves.toMatchObject({
      inboundOptIn: { source: "replied_start", changed: true, resubscribed: true },
    });
    expect(mocks.contactUpdateMany).toHaveBeenCalledWith({
      where: { id: whatsappScope.contactId, tenantId: whatsappScope.tenantId, optedOut: true },
      data: { optedOut: false, optedOutAt: null, optedInAt: new Date("2026-12-10T00:00:00Z"), optInSource: "replied_start" },
    });
    mocks.messageCreate.mockRejectedValueOnce({ code: "P2002" });
    await expect(createInboundMessageOnce({ ...input, optInSource: "replied_start" })).resolves.toBeNull();
    expect(mocks.contactUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("propagates a failed consent write from the same message transaction", async () => {
    mocks.contactUpdateMany.mockRejectedValue(new Error("consent unavailable"));
    await expect(createInboundMessageOnce({ ...input, optInSource: "inbound_message" })).rejects.toThrow("consent unavailable");
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });
});
