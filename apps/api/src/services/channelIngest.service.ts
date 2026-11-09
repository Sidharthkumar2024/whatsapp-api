import {
  prisma,
  ConversationChannel,
  MessageDirection,
  MessageStatus,
} from "@nexaflow/db";
import { emitToConversation } from "../lib/realtime";
import { pickNextAgent } from "./routing.service";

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
): string {
  return `${channel.toLowerCase()}:${externalId}`;
}

export interface IngestInput {
  tenantId: string;
  channel: ConversationChannel;
  /** Channel-scoped user id (webchat session id, IG/FB PSID). */
  externalId: string;
  /** Visitor-supplied display name, if any. */
  displayName?: string | null;
  /** Message text. */
  text: string;
  /** Optional media URL + kind. */
  mediaUrl?: string | null;
  mediaType?: string | null;
}

export interface IngestResult {
  conversationId: string;
  contactId: string;
  messageId: string;
}

/**
 * Ingest one inbound message on a non-WhatsApp channel: upsert the
 * channel contact, upsert the active conversation (tagged with the
 * channel + external id), persist the inbound message, and emit the same
 * realtime events the WhatsApp inbound path uses so the live inbox
 * updates. Returns the created ids.
 */
export async function ingestInboundChannelMessage(
  input: IngestInput,
): Promise<IngestResult> {
  if (input.channel === ConversationChannel.WHATSAPP) {
    // WhatsApp has its own richer inbound path; refuse to double-handle.
    throw new Error("Use the WhatsApp webhook path for WHATSAPP channel.");
  }
  const key = channelContactKey(input.channel, input.externalId);
  const name = input.displayName?.trim() || key;
  const now = new Date();

  const contact = await prisma.contact.upsert({
    where: { tenantId_phoneNumber: { tenantId: input.tenantId, phoneNumber: key } },
    update: { lastInteractionAt: now },
    create: {
      tenantId: input.tenantId,
      phoneNumber: key,
      name,
      tags: [],
      channel: input.channel,
      source: input.channel, // feeds Segments (WEBCHAT / INSTAGRAM / FACEBOOK)
      lastInteractionAt: now,
    },
  });

  const existing = await prisma.conversation.findFirst({
    where: {
      tenantId: input.tenantId,
      contactId: contact.id,
      channel: input.channel,
      isActive: true,
    },
    select: { id: true, agentId: true },
  });

  const assignedAgentId =
    existing?.agentId ?? (await pickNextAgent(input.tenantId));

  const conversation = existing
    ? await prisma.conversation.update({
        where: { id: existing.id },
        data: {
          lastMessageAt: now,
          lastInboundAt: now,
          agentId: assignedAgentId ?? undefined,
          slaBreachedAt: null,
        },
        select: { id: true },
      })
    : await prisma.conversation.create({
        data: {
          tenantId: input.tenantId,
          contactId: contact.id,
          channel: input.channel,
          channelUserId: input.externalId,
          isActive: true,
          lastMessageAt: now,
          lastInboundAt: now,
          agentId: assignedAgentId ?? undefined,
        },
        select: { id: true },
      });

  const message = await prisma.message.create({
    data: {
      conversationId: conversation.id,
      direction: MessageDirection.INBOUND,
      status: MessageStatus.DELIVERED,
      content: input.text,
      mediaUrl: input.mediaUrl ?? null,
      mediaType: input.mediaType ?? null,
    },
    select: { id: true },
  });

  emitToConversation(input.tenantId, conversation.id, "message:received", {
    conversationId: conversation.id,
    messageId: message.id,
  });
  emitToConversation(input.tenantId, conversation.id, "conversation:updated", {
    conversationId: conversation.id,
  });

  return {
    conversationId: conversation.id,
    contactId: contact.id,
    messageId: message.id,
  };
}
