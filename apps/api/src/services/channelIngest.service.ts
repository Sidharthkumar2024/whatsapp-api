import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { channelProviderMessageId } from "../lib/channelMessageIdentity";
import {
  prisma,
  Prisma,
  ConversationChannel,
  MessageDirection,
  MessageStatus,
} from "@nexaflow/db";
import { emitToConversation } from "../lib/realtime";
import { pickNextAgent } from "./routing.service";
import { createHash } from "node:crypto";
import { createNativeAiReplyOutbox } from "./nativeAiReplyOutbox.service";
import { fillSocialContactName, SOCIAL_CONTACT_LABEL } from "./socialContactName.service";

// =====================================================================
// Omnichannel inbound ingestion (T-042). The single seam every
// non-WhatsApp channel (webchat today; Instagram / Facebook DMs next)
// funnels through so their messages land in the SAME Conversation /
// Message model the agent inbox already renders.
//
// Identity: non-WhatsApp channels have no phone number, so the Contact
// is keyed by a synthetic namespaced phoneNumber ("<channel>:<externalId>")
// and tagged with `channel`. Those contacts are excluded from WhatsApp
// broadcast audiences (see campaign.service) so a fake number is never
// sent to Meta. WhatsApp inbound keeps its own richer path in
// whatsapp.routes (opt-out, CTWA, billing) — this service is for the
// lighter non-WhatsApp channels.
// =====================================================================

/** Build the synthetic contact phone key for a non-WhatsApp identity. */
export function channelContactKey(
  channel: ConversationChannel,
  externalId: string,
  receivingAccountId?: string,
): string {
  return receivingAccountId && channel !== ConversationChannel.WEBCHAT
    ? `${channel.toLowerCase()}:${receivingAccountId}:${externalId}`
    : `${channel.toLowerCase()}:${externalId}`;
}

export interface IngestInput {
  tenantId: string;
  channel: ConversationChannel;
  /** Channel-scoped user id (webchat session id, IG/FB PSID). */
  externalId: string;
  /** Signed provider message id and receiving account, required for social DMs. */
  providerMessageId?: string;
  receivingAccountId?: string;
  receivingAccountEpoch?: number;
  telegramConsent?: "STOP" | "START";
  /** Visitor-supplied display name, if any. */
  displayName?: string | null;
  /** Message text. */
  text: string;
  /** Optional media URL + kind. */
  mediaUrl?: string | null;
  mediaType?: string | null;
  /** Eligible text only. Social callers supply signed event time; widget retries a stable ID. */
  nativeReplyEligible?: boolean;
  inboundAt?: Date;
  clientMessageId?: string;
  inboundReplyId?: string;
  replyToProviderMessageId?: string;
}

export interface IngestResult {
  conversationId: string;
  contactId: string;
  messageId: string;
  duplicate?: boolean;
}

/**
 * Ingest one inbound message on a non-WhatsApp channel: upsert the
 * channel contact, upsert the active conversation (tagged with the
 * channel + external id), persist the inbound message, and emit the same
 * realtime events the WhatsApp inbound path uses so the live inbox
 * updates. Returns the created ids.
 */
export async function ingestInboundChannelMessage(input: IngestInput): Promise<IngestResult> {
  if (input.channel === ConversationChannel.WHATSAPP) throw new Error("Use the WhatsApp webhook path for WHATSAPP channel.");
  const social = input.channel === ConversationChannel.INSTAGRAM || input.channel === ConversationChannel.FACEBOOK || input.channel === ConversationChannel.TELEGRAM;
  if (input.channel === "TELEGRAM" && !Number.isInteger(input.receivingAccountEpoch)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A current Telegram webhook epoch is required.");
  if (social && (!input.receivingAccountId || !input.providerMessageId)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A signed provider message identity is required.");
  const providerId = social ? channelProviderMessageId(input.tenantId, input.channel as "INSTAGRAM" | "FACEBOOK" | "TELEGRAM", input.receivingAccountId!, input.providerMessageId!)
    : input.channel === ConversationChannel.WEBCHAT && input.clientMessageId
      ? `webchat:${createHash("sha256").update(JSON.stringify([input.tenantId, input.externalId, input.clientMessageId])).digest("hex")}` : null;
  const key = channelContactKey(input.channel, input.externalId, social ? input.receivingAccountId : undefined);
  const telegramConsent = input.channel === "TELEGRAM" ? input.telegramConsent : undefined;
  const metaChannel = input.channel === ConversationChannel.FACEBOOK || input.channel === ConversationChannel.INSTAGRAM ? input.channel : null;
  const name = input.displayName?.trim() || (metaChannel ? SOCIAL_CONTACT_LABEL[metaChannel] : key);
  const now = new Date();
  const persist = () => prisma.$transaction(async tx => {
    // Serialize first-contact and active-thread creation across deliveries/processes.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`channel-inbox:${input.tenantId}:${key}`}, 0))`;
    if (social) {
      const accounts = input.channel === ConversationChannel.TELEGRAM
        ? await tx.telegramBotConnection.findMany({ where: { id: input.receivingAccountId, status: "ACTIVE", webhookEpoch: input.receivingAccountEpoch }, select: { tenantId: true }, take: 2 })
        : input.channel === ConversationChannel.INSTAGRAM
        ? await tx.instagramAccount.findMany({ where: { igUserId: input.receivingAccountId, connected: true }, select: { tenantId: true }, take: 2 })
        : await tx.socialAccount.findMany({ where: { externalId: input.receivingAccountId, platform: "FACEBOOK", status: "CONNECTED" }, select: { tenantId: true }, take: 2 });
      const active = await tx.tenant.findFirst({ where: { id: input.tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
      if (accounts.length !== 1 || accounts[0].tenantId !== input.tenantId || !active) throw new ApiError(ErrorCodes.CONFLICT, 409, "The social account binding is unavailable or ambiguous.");
    }
    if (providerId) {
      const replay = await tx.message.findUnique({ where: { metaMessageId: providerId }, select: { id: true, conversation: { select: { id: true, tenantId: true, contactId: true, channel: true, channelUserId: true } } } });
      if (replay) {
        if (replay.conversation.tenantId !== input.tenantId || replay.conversation.channel !== input.channel || replay.conversation.channelUserId !== input.externalId) throw new ApiError(ErrorCodes.CONFLICT, 409, "The social message identity does not match its conversation.");
        return { conversationId: replay.conversation.id, contactId: replay.conversation.contactId, messageId: replay.id, duplicate: true };
      }
    }
    const contact = await tx.contact.upsert({
      where: { tenantId_phoneNumber: { tenantId: input.tenantId, phoneNumber: key } },
      update: { lastInteractionAt: now, ...(telegramConsent ? { optedOut: telegramConsent === "STOP" } : {}) },
      create: { tenantId: input.tenantId, phoneNumber: key, name, tags: [], channel: input.channel, source: input.channel, lastInteractionAt: now, ...(telegramConsent ? { optedOut: telegramConsent === "STOP" } : {}) },
    });
    const existing = await tx.conversation.findFirst({
      where: { tenantId: input.tenantId, contactId: contact.id, channel: input.channel, isActive: true },
      select: { id: true, agentId: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const assignedAgentId = existing?.agentId ?? await pickNextAgent(input.tenantId, { channel: input.channel });
    const conversation = existing
      ? await tx.conversation.update({ where: { id: existing.id, tenantId: input.tenantId }, data: { lastMessageAt: now, lastInboundAt: now, agentId: assignedAgentId ?? undefined, slaBreachedAt: null }, select: { id: true } })
      : await tx.conversation.create({ data: { tenantId: input.tenantId, contactId: contact.id, channel: input.channel, channelUserId: input.externalId, isActive: true, lastMessageAt: now, lastInboundAt: now, agentId: assignedAgentId ?? undefined }, select: { id: true } });
    const message = await tx.message.create({ data: {
      conversationId: conversation.id, direction: MessageDirection.INBOUND, status: MessageStatus.DELIVERED, content: input.text,
      mediaUrl: input.mediaUrl ?? null, mediaType: input.mediaType ?? null, ...(providerId ? { metaMessageId: providerId } : {}),
    }, select: { id: true } });
    if (telegramConsent) {
      await tx.telegramChatDestination.updateMany({ where: { tenantId: input.tenantId, connectionId: input.receivingAccountId, chatId: input.externalId, type: "PRIVATE" }, data: { status: telegramConsent === "STOP" ? "REVOKED" : "AUTHORIZED", authorizedAt: telegramConsent === "START" ? now : null, revision: { increment: 1 } } });
      if (telegramConsent === "STOP") {
        await tx.conversation.updateMany({ where: { id: conversation.id, tenantId: input.tenantId, channel: "TELEGRAM" }, data: { chatbotPaused: true, chatbotPausedUntil: null } });
        await tx.telegramOutbound.updateMany({ where: { tenantId: input.tenantId, connectionId: input.receivingAccountId, conversationId: conversation.id, status: { in: ["DRAFT", "SCHEDULED"] } }, data: { status: "CANCELLED", failureReason: "The Telegram recipient opted out.", revision: { increment: 1 } } });
      }
      // /start restores recipient authorization, not an operator's chatbot pause.
    }
    if (input.nativeReplyEligible && telegramConsent !== "STOP") await createNativeAiReplyOutbox(tx, {
      tenantId: input.tenantId, channel: input.channel, accountId: social ? input.receivingAccountId! : input.tenantId,
      messageId: message.id, inboundAt: input.inboundAt, eligible: !input.mediaUrl && !input.mediaType && Boolean(providerId),
      conversationId: conversation.id, contactId: contact.id, recipientId: input.externalId, inboundReplyId: input.inboundReplyId, replyToProviderMessageId: input.replyToProviderMessageId,
      providerMessageId: input.providerMessageId,
    });
    return { conversationId: conversation.id, contactId: contact.id, messageId: message.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 });
  let result: IngestResult;
  for (let attempt = 0; ; attempt += 1) {
    try { result = await persist(); break; }
    catch (error) {
      if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
    }
  }
  if (!result.duplicate) {
    emitToConversation(input.tenantId, result.conversationId, "message:received", { conversationId: result.conversationId, messageId: result.messageId });
    emitToConversation(input.tenantId, result.conversationId, "conversation:updated", { conversationId: result.conversationId });
    // Not awaited: Meta must get its answer without waiting for a profile lookup.
    if (metaChannel) void fillSocialContactName({ tenantId: input.tenantId, channel: metaChannel, accountId: input.receivingAccountId!, externalId: input.externalId,
      contactId: result.contactId, conversationId: result.conversationId });
  }
  return result;
}
