import { setTimeout as wait } from "node:timers/promises";
import { ConversationChannel, Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus } from "@nexaflow/shared";

export function activeWhatsAppConversationScope(tenantId: string, contactId: string) {
  return { tenantId, contactId, channel: ConversationChannel.WHATSAPP, isActive: true };
}

export async function findActiveWhatsAppConversation(
  tx: Prisma.TransactionClient,
  scope: ReturnType<typeof activeWhatsAppConversationScope>,
  wabaNumberId: string | null,
  isPrimary: boolean,
) {
  const orderBy = [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "asc" }] satisfies Prisma.ConversationOrderByWithRelationInput[];
  const select = { id: true, agentId: true, wabaNumberId: true, ctwaClid: true, adSourceId: true, lastInboundAt: true } as const;
  return await tx.conversation.findFirst({ where: { ...scope, wabaNumberId }, orderBy, select }) ??
    (isPrimary && wabaNumberId
      ? tx.conversation.findFirst({ where: { ...scope, wabaNumberId: null }, orderBy, select })
      : null);
}

const MAX_SERIALIZATION_RETRIES = 5;

export async function withWhatsAppConversationTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let retries = 0; ; retries += 1) {
    try {
      return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || retries >= MAX_SERIALIZATION_RETRIES) {
        throw error;
      }
      await wait(Math.random() * 5 * 2 ** (retries + 1));
    }
  }
}

/** Record an accepted send against the actual phone used by the provider call. */
export async function recordOutboundWhatsAppMessage(input: {
  tenantId: string;
  contactId: string;
  phoneNumberId: string;
  metaMessageId: string;
  content: string;
  templateId?: string;
}) {
  const { tenantId, contactId, phoneNumberId, metaMessageId, content, templateId } = input;
  const scope = activeWhatsAppConversationScope(tenantId, contactId);

  return withWhatsAppConversationTransaction(async (tx) => {
    const [tenant, contact, number] = await Promise.all([
      tx.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true } }),
      tx.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true } }),
      // A primary may have been replaced while Meta accepted the send. Keep
      // the log on that exact number even if its mirror is now disabled.
      tx.wabaNumber.findFirst({ where: { tenantId, phoneNumberId }, select: { id: true } }),
    ]);
    const isPrimary = tenant?.wabaPhoneNumber === phoneNumberId;
    if (!tenant || !contact || (!number && !isPrimary)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The provider accepted the send, but its number or contact changed before it could be logged in the inbox.");
    }

    const wabaNumberId = number?.id ?? null;
    const existing = await findActiveWhatsAppConversation(tx, scope, wabaNumberId, isPrimary);
    const now = new Date();
    const activity = { lastMessageAt: now, lastOutboundAt: now };
    const conversation = existing
      ? await tx.conversation.update({
          where: { id: existing.id, ...scope, wabaNumberId: existing.wabaNumberId },
          data: { ...activity, wabaNumberId },
          select: { id: true },
        })
      : await tx.conversation.create({ data: { ...scope, ...activity, wabaNumberId }, select: { id: true } });

    return tx.message.create({
      data: {
        conversationId: conversation.id,
        direction: MessageDirection.OUTBOUND,
        status: MessageStatus.SENT,
        content,
        templateId,
        metaMessageId,
      },
      select: { id: true, conversationId: true },
    });
  });
}
