import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  outbox: vi.fn(), destUpdate: vi.fn(), cancel: vi.fn(), pause: vi.fn(),
  transaction: vi.fn(), lock: vi.fn(), replay: vi.fn(), accounts: vi.fn(), tenant: vi.fn(),
  contactUpsert: vi.fn(),
  convFindFirst: vi.fn(),
  convCreate: vi.fn(),
  convUpdate: vi.fn(),
  msgCreate: vi.fn(),
  pickNextAgent: vi.fn(),
  emitToConversation: vi.fn(),
  fillName: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      $transaction: mocks.transaction,
      contact: { upsert: mocks.contactUpsert },
      conversation: {
        findFirst: mocks.convFindFirst,
        create: mocks.convCreate,
        update: mocks.convUpdate,
      },
      message: { create: mocks.msgCreate },
    },
  };
});
vi.mock("./nativeAiReplyOutbox.service", () => ({ createNativeAiReplyOutbox: mocks.outbox }));
vi.mock("../lib/realtime", () => ({
  emitToConversation: mocks.emitToConversation,
}));
vi.mock("./routing.service", () => ({ pickNextAgent: mocks.pickNextAgent }));
vi.mock("./socialContactName.service", () => ({ SOCIAL_CONTACT_LABEL: { FACEBOOK: "Messenger contact", INSTAGRAM: "Instagram contact" }, fillSocialContactName: mocks.fillName }));

import { ConversationChannel } from "@nexaflow/db";
import {
  ingestInboundChannelMessage,
  channelContactKey,
} from "./channelIngest.service";

beforeEach(() => {
  Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
  mocks.transaction.mockImplementation(async work => work({
    $executeRaw: mocks.lock, tenant: { findFirst: mocks.tenant }, instagramAccount: { findMany: mocks.accounts }, socialAccount: { findMany: mocks.accounts }, telegramBotConnection: { findMany: mocks.accounts }, telegramChatDestination: { updateMany: mocks.destUpdate }, telegramOutbound: { updateMany: mocks.cancel },
    contact: { upsert: mocks.contactUpsert }, conversation: { findFirst: mocks.convFindFirst, create: mocks.convCreate, update: mocks.convUpdate, updateMany: mocks.pause },
    message: { findUnique: mocks.replay, create: mocks.msgCreate },
  }));
  mocks.accounts.mockResolvedValue([{ tenantId: "t1" }]); mocks.tenant.mockResolvedValue({ id: "t1" }); mocks.replay.mockResolvedValue(null);
  mocks.contactUpsert.mockResolvedValue({ id: "c1" });
  mocks.convFindFirst.mockResolvedValue(null);
  mocks.convCreate.mockResolvedValue({ id: "conv1" });
  mocks.convUpdate.mockResolvedValue({ id: "existing" });
  mocks.msgCreate.mockResolvedValue({ id: "m1" });
  mocks.pickNextAgent.mockResolvedValue(null);
});

describe("channelContactKey", () => {
  it("namespaces the external id by lowercased channel", () => {
    expect(channelContactKey(ConversationChannel.WEBCHAT, "sess-9")).toBe("webchat:sess-9");
    expect(channelContactKey(ConversationChannel.INSTAGRAM, "psid1")).toBe("instagram:psid1");
  });
});

describe("ingestInboundChannelMessage", () => {
  it("refuses the WHATSAPP channel (it has its own path)", async () => {
    await expect(
      ingestInboundChannelMessage({
        tenantId: "t1",
        channel: ConversationChannel.WHATSAPP,
        externalId: "x",
        text: "hi",
      }),
    ).rejects.toThrow(/WhatsApp/);
  });

  it("creates a channel-tagged contact + conversation + message and emits", async () => {
    const r = await ingestInboundChannelMessage({
      tenantId: "t1",
      channel: ConversationChannel.WEBCHAT,
      externalId: "sess-9",
      displayName: "Visitor A",
      text: "Hello there",
    });

    expect(r).toEqual({ conversationId: "conv1", contactId: "c1", messageId: "m1" });

    // Contact upserted with the synthetic key + channel tag.
    const upsertArg = mocks.contactUpsert.mock.calls[0][0];
    expect(upsertArg.where.tenantId_phoneNumber.phoneNumber).toBe("webchat:sess-9");
    expect(upsertArg.create.channel).toBe(ConversationChannel.WEBCHAT);
    expect(upsertArg.create.source).toBe(ConversationChannel.WEBCHAT);

    // Conversation created with channel + channelUserId.
    const convArg = mocks.convCreate.mock.calls[0][0];
    expect(convArg.data.channel).toBe(ConversationChannel.WEBCHAT);
    expect(convArg.data.channelUserId).toBe("sess-9");

    // Inbound message persisted.
    const msgArg = mocks.msgCreate.mock.calls[0][0];
    expect(msgArg.data.direction).toBe("INBOUND");
    expect(msgArg.data.content).toBe("Hello there");

    // Realtime emitted for the live inbox.
    expect(mocks.emitToConversation).toHaveBeenCalledWith(
      "t1",
      "conv1",
      "message:received",
      { conversationId: "conv1", messageId: "m1" },
    );
    expect(mocks.emitToConversation).toHaveBeenCalledWith(
      "t1",
      "conv1",
      "conversation:updated",
      { conversationId: "conv1" },
    );
  });

  it("labels a new Messenger contact and asks for the name once, not on a replay", async () => {
    const event = { tenantId: "t1", channel: ConversationChannel.FACEBOOK, externalId: "USER", receivingAccountId: "PAGE", providerMessageId: "mid-1", text: "hi" };
    await ingestInboundChannelMessage(event);
    expect(mocks.contactUpsert.mock.calls[0][0].create).toMatchObject({ name: "Messenger contact", phoneNumber: "facebook:PAGE:USER" });
    expect(mocks.fillName).toHaveBeenCalledWith({ tenantId: "t1", channel: "FACEBOOK", accountId: "PAGE", externalId: "USER", contactId: "c1", conversationId: "conv1" });
    mocks.replay.mockResolvedValue({ id: "m1", conversation: { id: "conv1", tenantId: "t1", contactId: "c1", channel: "FACEBOOK", channelUserId: "USER" } });
    await ingestInboundChannelMessage(event);
    expect(mocks.fillName).toHaveBeenCalledTimes(1);
  });

  it("reuses an existing active conversation instead of creating one", async () => {
    mocks.convFindFirst.mockResolvedValue({ id: "existing", agentId: "a1" });
    await ingestInboundChannelMessage({
      tenantId: "t1",
      channel: ConversationChannel.WEBCHAT,
      externalId: "sess-9",
      text: "again",
    });
    expect(mocks.convCreate).not.toHaveBeenCalled();
    expect(mocks.convUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "existing", tenantId: "t1" } }),
    );
  });
});

describe("social message identity and durable dedupe", () => {
  const input = { tenantId: "t1", channel: ConversationChannel.INSTAGRAM, externalId: "sender", receivingAccountId: "IG1", providerMessageId: "mid-1", text: "hi" };
  it("requires the signed message and receiving account identity", async () => {
    await expect(ingestInboundChannelMessage({ ...input, providerMessageId: undefined })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.contactUpsert).not.toHaveBeenCalled();
  });
  it("keeps receiving accounts separate and saves the provider namespace", async () => {
    await ingestInboundChannelMessage(input);
    expect(mocks.contactUpsert.mock.calls[0][0].where.tenantId_phoneNumber.phoneNumber).toBe("instagram:IG1:sender");
    expect(mocks.msgCreate.mock.calls[0][0].data.metaMessageId).toMatch(/^omni:INSTAGRAM:IG1:[a-f0-9]{64}$/);
    expect(channelContactKey(ConversationChannel.INSTAGRAM, "sender", "IG2")).toBe("instagram:IG2:sender");
  });
  it("returns the existing message without creating contacts/threads or emitting again", async () => {
    mocks.replay.mockResolvedValue({ id: "old-message", conversation: { id: "old-thread", tenantId: "t1", channel: "INSTAGRAM", channelUserId: "sender", contactId: "old-contact" } });
    expect(await ingestInboundChannelMessage(input)).toEqual({ conversationId: "old-thread", contactId: "old-contact", messageId: "old-message", duplicate: true });
    expect(mocks.contactUpsert).not.toHaveBeenCalled(); expect(mocks.emitToConversation).not.toHaveBeenCalled();
  });
  it("fails closed on ambiguous or changed tenant binding before writing", async () => {
    for (const accounts of [[{ tenantId: "foreign" }], [{ tenantId: "t1" }, { tenantId: "foreign" }]]) {
      mocks.accounts.mockResolvedValueOnce(accounts);
      await expect(ingestInboundChannelMessage(input)).rejects.toMatchObject({ statusCode: 409 });
    }
    expect(mocks.contactUpsert).not.toHaveBeenCalled();
  });
});

it("Telegram STOP revokes recipient and queued work transactionally before any native reply", async () => {
  await ingestInboundChannelMessage({ tenantId: "t1", channel: "TELEGRAM", externalId: "123", receivingAccountId: "bot1", receivingAccountEpoch: 4, providerMessageId: "123:7", text: "STOP", nativeReplyEligible: true, telegramConsent: "STOP" });
  expect(mocks.contactUpsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ optedOut: true }), create: expect.objectContaining({ optedOut: true, channel: "TELEGRAM" }) }));
  expect(mocks.destUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "REVOKED" }) }));
  expect(mocks.cancel).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "CANCELLED" }) }));
  expect(mocks.pause).toHaveBeenCalledWith(expect.objectContaining({ data: { chatbotPaused: true, chatbotPausedUntil: null } }));
  expect(mocks.outbox).not.toHaveBeenCalled();
});
it("private /start restores Telegram recipient permission without unpausing an operator pause", async () => {
  await ingestInboundChannelMessage({ tenantId: "t1", channel: "TELEGRAM", externalId: "123", receivingAccountId: "bot1", receivingAccountEpoch: 4, providerMessageId: "123:8", text: "/start", nativeReplyEligible: false, telegramConsent: "START" });
  expect(mocks.contactUpsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ optedOut: false }) }));
  expect(mocks.destUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "AUTHORIZED" }) }));
  expect(mocks.pause).not.toHaveBeenCalled();
});
it("requires current webhook epoch for Telegram provider identities", async () => {
  await expect(ingestInboundChannelMessage({ tenantId: "t1", channel: "TELEGRAM", externalId: "123", receivingAccountId: "bot1", providerMessageId: "123:8", text: "Hi" })).rejects.toThrow("epoch");
  expect(mocks.transaction).not.toHaveBeenCalled();
});
