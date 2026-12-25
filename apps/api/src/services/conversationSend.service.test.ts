import { channelProviderMessageId } from "../lib/channelMessageIdentity";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  convFindFirst: vi.fn(),
  convUpdate: vi.fn(),
  msgCreate: vi.fn(),
  msgFindFirst: vi.fn(),
  sendWhatsAppText: vi.fn(),
  sendWhatsAppMedia: vi.fn(),
  sendWhatsAppLocation: vi.fn(),
  sendWhatsAppLocationRequest: vi.fn(),
  resolveSendIdentity: vi.fn(),
  publishWebchatMessage: vi.fn(() => Promise.resolve()),
  sendInstagramReply: vi.fn(),
  sendInstagramMediaReply: vi.fn(),
  sendFacebookReply: vi.fn(),
  sendFacebookMediaReply: vi.fn(),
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
      message: { create: mocks.msgCreate, findFirst: mocks.msgFindFirst },
    },
  };
});
vi.mock("./whatsapp.service", () => ({
  sendWhatsAppText: mocks.sendWhatsAppText,
  sendWhatsAppMedia: mocks.sendWhatsAppMedia,
  sendWhatsAppLocation: mocks.sendWhatsAppLocation,
  sendWhatsAppLocationRequest: mocks.sendWhatsAppLocationRequest,
}));
vi.mock("./wabaNumber.service", () => ({ resolveSendIdentity: mocks.resolveSendIdentity }));
vi.mock("./webchatStream.service", () => ({
  publishWebchatMessage: mocks.publishWebchatMessage,
}));
vi.mock("./igSend.service", () => ({
  sendInstagramReply: mocks.sendInstagramReply,
  sendInstagramMediaReply: mocks.sendInstagramMediaReply,
}));
vi.mock("./facebook.service", () => ({
  sendFacebookReply: mocks.sendFacebookReply,
  sendFacebookMediaReply: mocks.sendFacebookMediaReply,
}));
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

import { sendConversationInteractive, sendConversationLocation, sendConversationReply } from "./conversationSend.service";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { assertChannelAvailable } from "./channelAvailability.service";

function happyPath() {
  mocks.convFindFirst.mockResolvedValue({
    id: "c1",
    contactId: "ct1",
    agentId: null,
    channel: "WHATSAPP",
    firstResponseSeconds: null,
    lastInboundAt: new Date(),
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
  mocks.sendInstagramReply.mockResolvedValue({ ok: true, messageId: "ig.mid" });
  mocks.sendInstagramMediaReply.mockResolvedValue({ ok: true, messageId: "ig.media" });
  mocks.sendFacebookReply.mockResolvedValue({ ok: true, messageId: "fb.mid" });
  mocks.sendFacebookMediaReply.mockResolvedValue({ ok: true, messageId: "fb.media" });
});

describe("sendConversationReply", () => {
  const day = 24 * 60 * 60 * 1000;

  it.each(["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"])("blocks a disabled %s reply before transport, charging or message persistence", async channel => {
    happyPath(); const conversation = await mocks.convFindFirst(); mocks.convFindFirst.mockResolvedValue({ ...conversation, channel });
    vi.mocked(assertChannelAvailable).mockRejectedValueOnce(new Error("Channel disabled"));
    await expect(sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "Do not send" })).rejects.toThrow("Channel disabled");
    expect(assertChannelAvailable).toHaveBeenCalledWith(channel, "t1");
    expect(mocks.msgCreate).not.toHaveBeenCalled(); expect(mocks.sendWhatsAppText).not.toHaveBeenCalled(); expect(mocks.sendInstagramReply).not.toHaveBeenCalled(); expect(mocks.sendFacebookReply).not.toHaveBeenCalled(); expect(mocks.publishWebchatMessage).not.toHaveBeenCalled(); expect(mocks.debitMessage).not.toHaveBeenCalled();
  });

  it("rejects text, media and location at a known expired WhatsApp window before charging or sending", async () => {
    happyPath();
    const current = await mocks.convFindFirst();
    mocks.convFindFirst.mockResolvedValue({ ...current, lastInboundAt: new Date(Date.now() - day) });

    const target = { tenantId: "t1", conversationId: "c1" };
    await expect(sendConversationReply({ ...target, body: "hello" })).rejects.toThrow(/window has expired/i);
    await expect(sendConversationReply({ ...target, body: "", mediaUrl: "https://example.test/image.png" })).rejects.toThrow(/window has expired/i);
    await expect(sendConversationLocation({ ...target, latitude: 10, longitude: 20 })).rejects.toThrow(/window has expired/i);
    await expect(sendConversationInteractive({ ...target, message: { kind: "location_request", body: "Share your location" } })).rejects.toThrow(/window has expired/i);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppMedia).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppLocation).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppLocationRequest).not.toHaveBeenCalled();
    expect(mocks.assertCanAffordMessage).not.toHaveBeenCalled();
    expect(mocks.debitMessage).not.toHaveBeenCalled();
  });

  it("asks for a template when the customer has never written in this chat", async () => {
    const current = await mocks.convFindFirst();
    mocks.convFindFirst.mockResolvedValue({ ...current, lastInboundAt: null });
    await expect(sendConversationReply({ tenantId: "t1", conversationId: "conv1", body: "hello" })).rejects.toThrow(/approved template/i);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.debitMessage).not.toHaveBeenCalled();
  });

  it("sends during a fresh window using the thread's exact WhatsApp number", async () => {
    happyPath();
    const current = await mocks.convFindFirst();
    mocks.convFindFirst.mockResolvedValue({ ...current, lastInboundAt: new Date(), wabaNumberId: "second-number" });
    mocks.resolveSendIdentity.mockResolvedValue({ phoneNumberId: "SECOND", accessToken: "second-token" });
    await sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hello" });
    expect(mocks.resolveSendIdentity).toHaveBeenCalledWith("t1", "second-number");
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "SECOND" }));
  });

  it("requests location on the exact bound number and stores its action in the transcript", async () => {
    happyPath();
    const current = await mocks.convFindFirst();
    mocks.convFindFirst.mockResolvedValue({ ...current, lastInboundAt: new Date(), wabaNumberId: "second-number" });
    mocks.resolveSendIdentity.mockResolvedValue({ phoneNumberId: "SECOND", accessToken: "second-token" });
    mocks.sendWhatsAppLocationRequest.mockResolvedValue("wamid.location-request");
    const request = { tenantId: "t1", conversationId: "c1", message: { kind: "location_request", body: "Share your location" } } as const;
    await sendConversationInteractive(request);
    expect(mocks.resolveSendIdentity).toHaveBeenCalledWith("t1", "second-number");
    expect(mocks.sendWhatsAppLocationRequest).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "SECOND", body: "Share your location", to: "15551234567" }));
    expect(mocks.msgCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ content: "Share your location\n[Send location]", metaMessageId: "wamid.location-request" }) });

    mocks.resolveSendIdentity.mockResolvedValue(null);
    await expect(sendConversationInteractive(request)).rejects.toThrow(/reconnect/i);
    expect(mocks.sendWhatsAppLocationRequest).toHaveBeenCalledTimes(1);
  });

  it("does not fall back to the primary sender for an unavailable bound number", async () => {
    happyPath();
    const current = await mocks.convFindFirst();
    mocks.convFindFirst.mockResolvedValue({ ...current, wabaNumberId: "second-number" });
    mocks.resolveSendIdentity.mockResolvedValue(null);
    await expect(sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hello" })).rejects.toThrow(/reconnect/i);
    expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("runs the full pipeline and returns the message + metaMessageId", async () => {
    happyPath();
    const res = await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "hello",
      actorUserId: "u1",
    });
    expect(mocks.enforceCompliance).toHaveBeenCalledOnce();
    expect(mocks.assertCanAffordMessage).toHaveBeenCalledWith("t1", { metaBillingDirect: false });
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

  it("uses the same direct Meta billing decision for routing and wallet handling", async () => {
    happyPath();
    mocks.tenantFindUnique.mockResolvedValue({
      id: "t1",
      metaBusinessId: stampVerifiedMetaBusinessId("1234"),
      wabaId: "WABA",
      wabaPhoneNumber: "PNID",
      wabaAccessToken: "enc",
    });

    await sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hello" });

    expect(mocks.assertCanAffordMessage).toHaveBeenCalledWith("t1", { metaBillingDirect: true });
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(expect.objectContaining({ metaBillingDirect: true }));
    expect(mocks.debitMessage).toHaveBeenCalledWith("t1", "wamid.123", expect.objectContaining({ metaBillingDirect: true }));
  });

  it.each([false, true])("runs an internal final policy guard after sender preparation and blocks transport/ledger (media=%s)", async media => {
    happyPath();
    const beforeWhatsAppSend = vi.fn(async () => {
      expect(mocks.enforceCompliance).toHaveBeenCalledOnce();
      expect(mocks.assertCanSend).toHaveBeenCalledOnce();
      expect(mocks.assertCanAffordMessage).toHaveBeenCalledOnce();
      throw new Error("Store connection disabled during reply preparation");
    });
    await expect(sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "Offer",
      ...(media ? { mediaUrl: "https://example.test/product.png", mediaType: "image" as const } : {}), beforeWhatsAppSend,
    })).rejects.toThrow("connection disabled");
    expect(beforeWhatsAppSend).toHaveBeenCalledOnce();
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled(); expect(mocks.sendWhatsAppMedia).not.toHaveBeenCalled();
    expect(mocks.debitMessage).not.toHaveBeenCalled(); expect(mocks.recordSend).not.toHaveBeenCalled(); expect(mocks.msgCreate).not.toHaveBeenCalled();
  });

  it("counts an explicit Inbox reply and leaves a send with only a billing actor unclassified", async () => {
    happyPath();
    const input = { tenantId: "t1", conversationId: "c1", body: "hello", actorUserId: "u1" };
    await sendConversationReply({ ...input, isHumanInboxReply: true });
    await sendConversationReply(input);
    expect(mocks.msgCreate.mock.calls.map(([{ data }]) => data.inboxHumanReply)).toEqual([true, undefined]);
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

  it("sends a WhatsApp image via sendWhatsAppMedia (caption = body)", async () => {
    happyPath();
    mocks.sendWhatsAppMedia.mockResolvedValue("wamid.media");
    const out = await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "look at this",
      mediaUrl: "https://cdn.example.com/pic.jpg",
      mediaType: "image",
    });
    expect(out.metaMessageId).toBe("wamid.media");
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaType: "image",
        link: "https://cdn.example.com/pic.jpg",
        caption: "look at this",
      }),
    );
    // debited like any WhatsApp send.
    expect(mocks.debitMessage).toHaveBeenCalled();
  });

  it("persists media on a WEBCHAT reply and publishes the mediaUrl", async () => {
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "WEBCHAT",
      channelUserId: "sess-9",
      contact: { id: "ct1", phoneNumber: "webchat:sess-9", optedOut: false },
    });
    await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "",
      mediaUrl: "https://cdn.example.com/pic.jpg",
      mediaType: "image",
    });
    expect(mocks.sendWhatsAppMedia).not.toHaveBeenCalled();
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ mediaUrl: "https://cdn.example.com/pic.jpg" }),
      }),
    );
    expect(mocks.publishWebchatMessage).toHaveBeenCalledWith(
      "t1",
      "sess-9",
      expect.objectContaining({ mediaUrl: "https://cdn.example.com/pic.jpg" }),
    );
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
    expect(mocks.enforceCompliance).toHaveBeenCalledOnce();
  });

  it("waits for Instagram acknowledgement and persists the provider id", async () => {
    mocks.msgFindFirst.mockResolvedValue({ metaMessageId: channelProviderMessageId("t1", "INSTAGRAM", "IG1", "inbound") });
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "INSTAGRAM",
      channelUserId: "ig-user",
      contact: { id: "ct1", phoneNumber: "instagram:ig-user", optedOut: false },
    });
    mocks.msgCreate.mockResolvedValue({ id: "m-ig", createdAt: new Date() });
    const out = await sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hello" });
    expect(mocks.sendInstagramReply).toHaveBeenCalledWith("t1", "ig-user", "hello", "IG1");
    expect(mocks.msgCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "SENT", metaMessageId: "ig.mid", failureReason: null }),
    }));
    expect(out.metaMessageId).toBe("ig.mid");
  });

  it("persists a FAILED Facebook message and surfaces the transport error", async () => {
    mocks.msgFindFirst.mockResolvedValue({ metaMessageId: channelProviderMessageId("t1", "FACEBOOK", "PAGE1", "inbound") });
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "FACEBOOK",
      channelUserId: "fb-user",
      contact: { id: "ct1", phoneNumber: "facebook:fb-user", optedOut: false },
    });
    mocks.msgCreate.mockResolvedValue({ id: "m-fb", createdAt: new Date() });
    mocks.sendFacebookReply.mockResolvedValue({ ok: false, error: "Facebook 401: expired" });
    await expect(sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hello" }))
      .rejects.toThrow(/Facebook 401/);
    expect(mocks.msgCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "FAILED", failureReason: "Facebook 401: expired" }),
    }));
  });

  it("threads a valid reply: quotes the in-conversation message and stores replyToId", async () => {
    happyPath();
    // The quoted message is found IN this conversation.
    mocks.msgFindFirst.mockResolvedValue({ id: "orig", metaMessageId: "wamid.orig" });
    await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "quoted reply",
      replyToMessageId: "orig",
    });
    // Scoped lookup is conversation-scoped, never by the bare id alone.
    expect(mocks.msgFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "orig", conversationId: "c1" },
      }),
    );
    // WhatsApp threads the reply via the resolved provider id.
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(
      expect.objectContaining({ contextMessageId: "wamid.orig" }),
    );
    // The stored replyToId is the RESOLVED local id.
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ replyToId: "orig" }) }),
    );
  });

  it("never persists a foreign replyToId: an out-of-conversation quote resolves to null", async () => {
    happyPath();
    // The claimed quote does NOT belong to this conversation → lookup returns null.
    mocks.msgFindFirst.mockResolvedValue(null);
    await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "sneaky",
      replyToMessageId: "foreign-msg-from-another-conversation",
    });
    // No threading (no valid provider id) and — critically — replyToId is NOT
    // the caller-supplied id, so GET /:id can never dereference a foreign row.
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(
      expect.objectContaining({ contextMessageId: undefined }),
    );
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ replyToId: null }) }),
    );
  });

  it("stores replyToId on a non-WhatsApp reply only when the quote is in-conversation", async () => {
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "WEBCHAT",
      contact: { id: "ct1", phoneNumber: "webchat:sess-9", optedOut: false },
    });
    mocks.msgFindFirst.mockResolvedValue(null); // foreign id
    await sendConversationReply({
      tenantId: "t1",
      conversationId: "c1",
      body: "web reply",
      replyToMessageId: "foreign",
    });
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ replyToId: null }) }),
    );
  });

  it("rejects when WhatsApp is not configured", async () => {
    mocks.convFindFirst.mockResolvedValue({
      id: "c1",
      channel: "WHATSAPP", lastInboundAt: new Date(),
      contact: { id: "ct1", phoneNumber: "+1", optedOut: false },
    });
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1", wabaPhoneNumber: null, wabaAccessToken: null });
    await expect(
      sendConversationReply({ tenantId: "t1", conversationId: "c1", body: "hi" }),
    ).rejects.toThrow(/not configured/i);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });
});

it("fails legacy social threads closed instead of selecting the current connection", async () => {
  mocks.convFindFirst.mockResolvedValue({ id: "legacy", channel: "INSTAGRAM", channelUserId: "user", contact: { id: "contact", phoneNumber: "instagram:user", optedOut: false } });
  mocks.msgFindFirst.mockResolvedValue(null);
  await expect(sendConversationReply({ tenantId: "t1", conversationId: "legacy", body: "hi" })).rejects.toThrow(/newly verified thread/);
  expect(mocks.sendInstagramReply).not.toHaveBeenCalled();
});

it("does not send text or relabel an unsupported social attachment as an image", async () => {
  mocks.convFindFirst.mockResolvedValue({ id: "social", channel: "FACEBOOK", channelUserId: "user", contact: { id: "contact", phoneNumber: "facebook:user", optedOut: false } });
  await expect(sendConversationReply({ tenantId: "t1", conversationId: "social", body: "caption", mediaUrl: "https://example.test/audio.ogg", mediaType: "audio" })).rejects.toThrow(/Only image attachments/);
  expect(mocks.sendFacebookReply).not.toHaveBeenCalled(); expect(mocks.sendFacebookMediaReply).not.toHaveBeenCalled();
  expect(mocks.msgCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("./channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
