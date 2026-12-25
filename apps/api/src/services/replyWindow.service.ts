import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { isReplyWindowOpen } from "../lib/whatsappReplyWindow";

/** Chats on the business's primary WhatsApp number, which these senders use. */
export function primaryWhatsAppChat(tenantId: string) {
  return {
    tenantId, channel: "WHATSAPP",
    OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId, isPrimary: true } }],
  } satisfies Prisma.ConversationWhereInput;
}

/**
 * Free text may go out only within 24 hours of the customer's last message
 * (Meta's rule, ADR-141). No message from them means the window is closed.
 */
export async function hasOpenReplyWindow(tenantId: string, contactId: string): Promise<boolean> {
  const chat = await prisma.conversation.findFirst({
    where: { ...primaryWhatsAppChat(tenantId), contactId, lastInboundAt: { not: null } },
    orderBy: { lastInboundAt: "desc" },
    select: { lastInboundAt: true },
  });
  return isReplyWindowOpen(chat?.lastInboundAt);
}

export async function assertOpenReplyWindow(tenantId: string, contactId: string): Promise<void> {
  if (await hasOpenReplyWindow(tenantId, contactId)) return;
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400,
    "WhatsApp allows a free message only within 24 hours of the customer's last message. Send an approved template instead.");
}
