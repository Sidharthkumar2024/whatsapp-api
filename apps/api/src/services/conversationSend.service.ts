import { channelReceivingAccount } from "../lib/channelMessageIdentity";
import { prisma, ConversationChannel, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus } from "@nexaflow/shared";
import {
  sendWhatsAppText,
  sendWhatsAppMedia,
  sendWhatsAppLocation,
  sendWhatsAppLocationRequest,
  sendWhatsAppPhoneRequest,
  sendWhatsAppCallPermissionRequest,
  sendWhatsAppReaction,
  sendWhatsAppButtons,
  sendWhatsAppList,
  sendWhatsAppContacts,
} from "./whatsapp.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { ComplianceScope, enforceCompliance } from "./compliance.service";
import { resolveSendIdentity } from "./wabaNumber.service";
import { sendInstagramReply, sendInstagramMediaReply } from "./igSend.service";
import { sendFacebookReply, sendFacebookMediaReply } from "./facebook.service";
import { publishWebchatMessage } from "./webchatStream.service";
import { assertWhatsAppReplyWindow } from "../lib/whatsappReplyWindow";
import { assertChannelAvailable } from "./channelAvailability.service";

// =====================================================================
// Shared outbound-reply pipeline. The agent inbox routes and (soon) the
// automation runner all send a text on a conversation the same way:
// compliance → affordability → throttle → provider send → record → debit →
// persist the OUTBOUND message. Extracted here so there is ONE audited,
// billed path instead of the logic being copy-pasted per call site. Callers
// own their own conversation-state update + realtime/audit afterwards.
// =====================================================================

/** Resolve + decrypt a tenant's WhatsApp Cloud API credentials, or throw. */
export async function getTenantWabaConfig(
  tenantId: string,
): Promise<{ phoneNumberId: string; accessToken: string }> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant?.wabaPhoneNumber || !tenant?.wabaAccessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp Business API is not configured for this tenant.",
    );
  }
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp access token failed to decrypt.",
    );
  }
  return { phoneNumberId: tenant.wabaPhoneNumber, accessToken };
}

export interface SendConversationReplyInput {
  tenantId: string;
  conversationId: string;
  /** Text body (caption when media is attached). May be empty for media-only. */
  body: string;
  /** Optional media attachment (image/video/document) sent with the reply. */
  mediaUrl?: string;
  mediaType?: "image" | "video" | "audio" | "document";
  /** Local id of the message being quoted (reply-to). */
  replyToMessageId?: string;
  /** Attributed actor for the wallet-debit audit trail; omit for system/automation sends. */
  actorUserId?: string;
  actorImpersonating?: boolean;
  actorAuthSessionVersion?: number;
  actorPlatformSessionId?: string;
  /** An authenticated operator deliberately sent this from the Inbox. */
  isHumanInboxReply?: boolean;
  /** Debit reason; defaults to `Conversation reply <id>`. */
  reason?: string;
  /** Run the compliance firewall (heuristics-only) before sending. Default true. */
  enforceComplianceCheck?: boolean;
  /** Internal policy recheck after reply preparation, immediately before the WhatsApp send. */
  beforeWhatsAppSend?: () => Promise<void>;
}

type ReplyConversation = {
  channel: ConversationChannel;
  lastInboundAt: Date | null;
  wabaNumberId: string | null;
  contact: { optedOut: boolean };
};

function assertReplyContact(conversation: ReplyConversation) {
  if (conversation.contact.optedOut) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot reply.");
  }
  if (conversation.channel === ConversationChannel.WHATSAPP) {
    assertWhatsAppReplyWindow(conversation.lastInboundAt);
  }
}

async function checkWhatsAppSender(tenantId: string, conversation: ReplyConversation) {
  const config = await getReplySender(tenantId, conversation.wabaNumberId);
  const billing = await resolveWhatsAppMessageBilling(tenantId, config);
  await assertCanAffordMessage(tenantId, billing);
  await assertCanSend(tenantId, { phoneNumberId: config.phoneNumberId });
  assertWhatsAppReplyWindow(conversation.lastInboundAt);
  return { config, billing };
}

/** Preflight before the caller creates an external resource for a reply. */
export async function checkConversationReplyEligibility(tenantId: string, conversation: ReplyConversation) {
  await assertChannelAvailable(conversation.channel, tenantId);
  assertReplyContact(conversation);
  if (conversation.channel === ConversationChannel.WHATSAPP) await checkWhatsAppSender(tenantId, conversation);
}

/**
 * Send a plain-text reply on a conversation: validate (exists, not opted out),
 * optionally enforce compliance, gate on affordability + throttle, send via the
 * provider, record + debit, and persist the OUTBOUND message. Returns the
 * created message plus the conversation row (scalars + contact) so the caller
 * can apply its own state update.
 */
export async function sendConversationReply(input: SendConversationReplyInput) {
  const { tenantId, conversationId, body } = input;
  const enforceComplianceCheck = input.enforceComplianceCheck ?? true;

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    include: { contact: { select: { id: true, phoneNumber: true, optedOut: true } } },
  });
  // (conversation.wabaNumberId selects the sending number below.)
  if (!conversation) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }
  await assertChannelAvailable(conversation.channel, tenantId);
  assertReplyContact(conversation);

  // Reply-to-quote: resolve the quoted message ONCE, scoped to THIS
  // conversation. We persist replyToId only when the target is confirmed to
  // live in this conversation — never the caller-supplied id verbatim — so a
  // client cannot make a reply point at another conversation's / tenant's
  // message (which GET /:id would then dereference and disclose). A foreign or
  // unknown id simply resolves to null: no quote, no error.
  const quoted = input.replyToMessageId
    ? await prisma.message.findFirst({
        where: { id: input.replyToMessageId, conversationId },
        select: { id: true, metaMessageId: true },
      })
    : null;

  // Compliance is channel-agnostic: a prohibited reply cannot bypass the
  // firewall merely because it is sent through Instagram/Facebook/webchat.
  if (enforceComplianceCheck) {
    await enforceCompliance({
      tenantId,
      userId: input.actorUserId,
      scope: ComplianceScope.REPLY,
      refId: conversation.id,
      content: body,
      heuristicsOnly: true,
    });
  }

  if (conversation.channel === ConversationChannel.TELEGRAM) {
    if (!input.actorUserId || input.mediaUrl || input.mediaType || input.replyToMessageId) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Telegram currently supports an authenticated plain-text Inbox reply only.");
    return (await import("./telegramOutbound.service")).sendTelegramInboxText({ tenantId, userId: input.actorUserId, authSessionVersion: input.actorAuthSessionVersion, platformSessionId: input.actorPlatformSessionId, impersonating: input.actorImpersonating }, conversationId, body);
  }

  // Non-WhatsApp channels are not wallet-billed. Instagram/Facebook are
  // provider-acknowledged before SENT is persisted; transport failures are
  // retained as FAILED rows so agents can retry with an honest status.
  if (conversation.channel !== ConversationChannel.WHATSAPP) {
    const providerIds: string[] = [];
    let deliveryError: string | null = null;
    if (
      conversation.channel === ConversationChannel.INSTAGRAM ||
      conversation.channel === ConversationChannel.FACEBOOK
    ) {
      if (!conversation.channelUserId) {
        deliveryError = `${conversation.channel} recipient id is unavailable.`;
      } else if (input.mediaUrl && input.mediaType !== "image") {
        deliveryError = "Only image attachments are supported for Instagram and Messenger replies. This attachment was not sent.";
      } else {
        const inbound = await prisma.message.findFirst({
          where: { conversationId: conversation.id, conversation: { tenantId }, direction: MessageDirection.INBOUND,
            metaMessageId: { startsWith: `omni:${conversation.channel}:` } },
          select: { metaMessageId: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        const receivingAccountId = channelReceivingAccount(inbound?.metaMessageId, conversation.channel);
        if (!receivingAccountId) deliveryError = "This legacy social thread has no verified receiving account. Reply in a newly verified thread.";
        const sendText = conversation.channel === ConversationChannel.INSTAGRAM
          ? sendInstagramReply
          : sendFacebookReply;
        const sendMedia = conversation.channel === ConversationChannel.INSTAGRAM
          ? sendInstagramMediaReply
          : sendFacebookMediaReply;
        if (body && !deliveryError) {
          const result = await sendText(tenantId, conversation.channelUserId, body, receivingAccountId!);
          if (!result.ok) deliveryError = result.error ?? `${conversation.channel} text delivery failed.`;
          if (result.messageId) providerIds.push(result.messageId);
        }
        if (!deliveryError && input.mediaUrl) {
          const result = await sendMedia(tenantId, conversation.channelUserId, input.mediaUrl, receivingAccountId!);
          if (!result.ok) deliveryError = result.error ?? `${conversation.channel} media delivery failed.`;
          if (result.messageId) providerIds.push(result.messageId);
        }
      }
    }
    const message = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction: MessageDirection.OUTBOUND,
        status: deliveryError ? MessageStatus.FAILED : MessageStatus.SENT,
        content: body,
        mediaUrl: input.mediaUrl ?? null,
        mediaType: input.mediaType ?? null,
        replyToId: quoted?.id ?? null,
        metaMessageId: providerIds.length ? providerIds.join("|") : null,
        failureReason: deliveryError,
      },
    });
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: new Date(), lastOutboundAt: new Date() },
    });
    if (
      conversation.channel === ConversationChannel.WEBCHAT &&
      conversation.channelUserId
    ) {
      // Push to the visitor's live SSE stream (widget renders instantly;
      // the poll endpoint is the fallback).
      void publishWebchatMessage(tenantId, conversation.channelUserId, {
        id: message.id,
        from: "business",
        text: body,
        mediaUrl: input.mediaUrl ?? null,
        at: message.createdAt,
      }).catch(() => undefined);
    }
    if (deliveryError) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 502, deliveryError);
    }
    return { message, metaMessageId: providerIds.join("|"), conversation };
  }

  // Gate checks before we mutate Meta state.
  // Multi-number inbox: send from the number this thread is bound to when
  // set; otherwise fall back to the tenant's primary credentials.
  const { config, billing } = await checkWhatsAppSender(tenantId, conversation);

  const to = conversation.contact.phoneNumber.replace(/^\+/, "");
  // Quoted message's provider id (from the conversation-scoped lookup above)
  // so WhatsApp threads the reply. undefined when there is no valid quote.
  const contextMessageId = quoted?.metaMessageId ?? undefined;
  await input.beforeWhatsAppSend?.();
  const metaMessageId = input.mediaUrl
    ? await sendWhatsAppMedia({
        ...billing,
        tenantId,
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to,
        mediaType: input.mediaType ?? "image",
        link: input.mediaUrl,
        caption: body || undefined,
        contextMessageId,
      })
    : await sendWhatsAppText({
        ...billing,
        tenantId,
        phoneNumberId: config.phoneNumberId,
        accessToken: config.accessToken,
        to,
        body,
        contextMessageId,
      });
  await recordSend(tenantId, { phoneNumberId: config.phoneNumberId });
  await debitMessage(tenantId, metaMessageId, {
    ...billing,
    actorUserId: input.actorUserId,
    reason: input.reason ?? `Conversation reply ${conversation.id}`,
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content: body,
      mediaUrl: input.mediaUrl ?? null,
      mediaType: input.mediaType ?? null,
      replyToId: quoted?.id ?? null,
      metaMessageId,
      inboxHumanReply: input.isHumanInboxReply && input.actorUserId ? true : undefined,
    },
  });

  return { message, metaMessageId, conversation };
}

/** Credentials for one number, or the account's main number when none is given. */
export async function getReplySender(tenantId: string, wabaNumberId?: string | null) {
  if (!wabaNumberId) return getTenantWabaConfig(tenantId);
  const sender = await resolveSendIdentity(tenantId, wabaNumberId);
  if (!sender) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect the WhatsApp number for this conversation before replying.");
  }
  return sender;
}

interface MessageReaction {
  emoji: string;
  from: "CUSTOMER" | "AGENT";
}

/**
 * React to a message in a conversation with an emoji (agent side). Sends the
 * reaction to WhatsApp and records it on the target message's `reactions` so
 * the inbox can render it on the bubble. An empty emoji removes the agent's
 * reaction. WhatsApp allows one reaction per sender, so an agent re-react
 * replaces the previous one.
 */
export async function sendConversationReaction(input: {
  tenantId: string;
  conversationId: string;
  messageId: string;
  emoji: string;
  actorUserId?: string;
}) {
  const { tenantId, conversationId, messageId } = input;
  const emoji = input.emoji.trim();

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    include: { contact: { select: { id: true, phoneNumber: true, optedOut: true } } },
  });
  if (!conversation) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }
  if (conversation.channel !== ConversationChannel.WHATSAPP) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reactions are only supported on WhatsApp.");
  }

  const target = await prisma.message.findFirst({
    where: { id: messageId, conversationId },
    select: { id: true, metaMessageId: true, reactions: true },
  });
  if (!target?.metaMessageId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This message can't be reacted to yet.");
  }

  const config = await getReplySender(tenantId, conversation.wabaNumberId);
  await assertCanSend(tenantId, { phoneNumberId: config.phoneNumberId });

  await sendWhatsAppReaction({
    tenantId,
    phoneNumberId: config.phoneNumberId,
    accessToken: config.accessToken,
    to: conversation.contact.phoneNumber.replace(/^\+/, ""),
    messageId: target.metaMessageId,
    emoji,
  });
  await recordSend(tenantId, { phoneNumberId: config.phoneNumberId });

  // Merge: one reaction per sender. Drop the agent's prior reaction, then add
  // the new one unless the emoji is empty (a removal).
  const current = Array.isArray(target.reactions) ? (target.reactions as unknown as MessageReaction[]) : [];
  const others = current.filter((r) => r && r.from !== "AGENT");
  const next = emoji ? [...others, { emoji, from: "AGENT" as const }] : others;

  const message = await prisma.message.update({
    where: { id: target.id },
    data: { reactions: next as unknown as Prisma.InputJsonValue },
  });
  return { message, conversation };
}

export interface SendConversationLocationInput {
  tenantId: string;
  conversationId: string;
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
  actorUserId?: string;
  isHumanInboxReply?: boolean;
}

/**
 * Send a location pin on a WhatsApp conversation. Mirrors sendConversationReply
 * (validate, afford + throttle, resolve the bound number, send, debit, persist)
 * but for a location message. The stored OUTBOUND message carries a maps link
 * as its content so the inbox renders + linkifies it.
 */
export async function sendConversationLocation(input: SendConversationLocationInput) {
  const { tenantId, conversationId, latitude, longitude } = input;

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    include: { contact: { select: { id: true, phoneNumber: true, optedOut: true } } },
  });
  if (!conversation) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }
  if (conversation.contact.optedOut) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot reply.");
  }
  if (conversation.channel !== ConversationChannel.WHATSAPP) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Location messages are only supported on WhatsApp.");
  }
  assertWhatsAppReplyWindow(conversation.lastInboundAt);

  const label = input.name?.trim() || input.address?.trim() || "Location";
  const content = `📍 ${label}\nhttps://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;

  const config = await getReplySender(tenantId, conversation.wabaNumberId);
  const billing = await resolveWhatsAppMessageBilling(tenantId, config);
  await assertCanAffordMessage(tenantId, billing);
  await assertCanSend(tenantId, { phoneNumberId: config.phoneNumberId });
  assertWhatsAppReplyWindow(conversation.lastInboundAt);

  const to = conversation.contact.phoneNumber.replace(/^\+/, "");
  const metaMessageId = await sendWhatsAppLocation({
    ...billing,
    tenantId,
    phoneNumberId: config.phoneNumberId,
    accessToken: config.accessToken,
    to,
    latitude,
    longitude,
    name: input.name,
    address: input.address,
  });
  await recordSend(tenantId, { phoneNumberId: config.phoneNumberId });
  await debitMessage(tenantId, metaMessageId, {
    ...billing,
    actorUserId: input.actorUserId,
    reason: `Conversation location ${conversation.id}`,
  });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: MessageDirection.OUTBOUND,
      status: MessageStatus.SENT,
      content,
      metaMessageId,
      inboxHumanReply: input.isHumanInboxReply && input.actorUserId ? true : undefined,
    },
  });

  return { message, metaMessageId, conversation };
}

export type ConversationInteractive =
  | { kind: "buttons"; body: string; buttons: string[]; header?: string; footer?: string }
  | { kind: "list"; body: string; buttonLabel: string; rows: Array<{ title: string; description?: string }>; header?: string; footer?: string }
  | { kind: "location_request"; body: string }
  | { kind: "phone_request"; body: string }
  | { kind: "call_permission"; body: string }
  | { kind: "contact"; name: string; phone: string };

/** Pure: the text kept in the inbox for an interactive message. */
export function interactiveTranscript(m: ConversationInteractive): string {
  if (m.kind === "buttons") return `${m.body}\n${m.buttons.map((b) => `[${b}]`).join(" ")}`;
  if (m.kind === "list") return `${m.body}\n${m.rows.map((r) => `• ${r.title}`).join("\n")}`;
  if (m.kind === "location_request") return `${m.body}\n[Send location]`;
  if (m.kind === "call_permission") return `${m.body}\n[Allow WhatsApp calls]`;
  if (m.kind === "phone_request") return `${m.body}\n[Share phone number]`;
  return `👤 ${m.name} · ${m.phone}`;
}

/**
 * Send a reply-button message, list menu, contact card or location request on a WhatsApp
 * conversation, with the same checks as a text reply: not opted out, inside
 * the 24-hour window, compliance on the text, affordable, throttled, debited
 * on the ledger after the provider accepts it, and stored in the thread.
 */
export async function sendConversationInteractive(input: {
  tenantId: string; conversationId: string; actorUserId?: string; message: ConversationInteractive;
  isHumanInboxReply?: boolean;
}) {
  const { tenantId, conversationId, message: m } = input;
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    include: { contact: { select: { id: true, phoneNumber: true, optedOut: true } } },
  });
  if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  if (conversation.contact.optedOut) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot reply.");
  if (conversation.channel !== ConversationChannel.WHATSAPP) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Interactive replies are only supported on WhatsApp.");
  }
  assertWhatsAppReplyWindow(conversation.lastInboundAt);
  const content = interactiveTranscript(m);
  await enforceCompliance({
    tenantId, userId: input.actorUserId, scope: ComplianceScope.REPLY, refId: conversation.id, content, heuristicsOnly: true,
  });

  const config = await getReplySender(tenantId, conversation.wabaNumberId);
  const billing = await resolveWhatsAppMessageBilling(tenantId, config);
  await assertCanAffordMessage(tenantId, billing);
  await assertCanSend(tenantId, { phoneNumberId: config.phoneNumberId });
  assertWhatsAppReplyWindow(conversation.lastInboundAt);

  const base = { ...billing, tenantId, phoneNumberId: config.phoneNumberId, accessToken: config.accessToken, to: conversation.contact.phoneNumber.replace(/^\+/, "") };
  let metaMessageId: string;
  switch (m.kind) {
    case "buttons":
      metaMessageId = await sendWhatsAppButtons({ ...base, body: m.body, header: m.header, footer: m.footer, buttons: m.buttons.map((title, i) => ({ id: `qr_${i + 1}`, title })) });
      break;
    case "list":
      metaMessageId = await sendWhatsAppList({ ...base, body: m.body, header: m.header, footer: m.footer, buttonLabel: m.buttonLabel, rows: m.rows.map((row, i) => ({ id: `qr_row_${i + 1}`, ...row })) });
      break;
    case "location_request":
      metaMessageId = await sendWhatsAppLocationRequest({ ...base, body: m.body });
      break;
    case "call_permission":
      metaMessageId = await sendWhatsAppCallPermissionRequest({ ...base, body: m.body });
      break;
    case "phone_request":
      metaMessageId = await sendWhatsAppPhoneRequest({ ...base, body: m.body });
      break;
    case "contact":
      metaMessageId = await sendWhatsAppContacts({ ...base, contacts: [{ name: m.name, phone: m.phone }] });
      break;
  }
  await recordSend(tenantId, { phoneNumberId: config.phoneNumberId });
  await debitMessage(tenantId, metaMessageId, { ...billing, actorUserId: input.actorUserId, reason: `Conversation reply ${conversation.id}` });
  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id, direction: MessageDirection.OUTBOUND, status: MessageStatus.SENT, content, metaMessageId,
      inboxHumanReply: input.isHumanInboxReply && input.actorUserId ? true : undefined,
    },
  });
  return { message, metaMessageId, conversation };
}
