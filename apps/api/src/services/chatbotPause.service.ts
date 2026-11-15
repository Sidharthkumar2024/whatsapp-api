import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, type UserRole } from "@nexaflow/shared";
import { conversationAssignmentScope, type ChatAccess } from "./conversationAccess";

export const CHATBOT_PAUSED_REASON = "Chatbot paused for this WhatsApp conversation.";

export async function isConversationChatbotPaused({ tenantId, conversationId, contactId }: {
  tenantId: string;
  conversationId?: string | null;
  contactId?: string | null;
}, db: Pick<Prisma.TransactionClient, "conversation"> = prisma): Promise<boolean> {
  if (!conversationId && !contactId) return false;
  const paused = await db.conversation.findFirst({
    where: {
      tenantId,
      channel: "WHATSAPP",
      contact: { tenantId },
      chatbotPaused: true,
      // A timed pause ("2 hours") ends on its own.
      OR: [{ chatbotPausedUntil: null }, { chatbotPausedUntil: { gt: new Date() } }],
      ...(conversationId ? { id: conversationId } : {
        contactId: contactId!,
        isActive: true,
        // Visual flows without a thread send from the tenant's primary number.
        AND: [{ OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId, isPrimary: true } }] }],
      }),
    },
    select: { id: true },
  });
  return Boolean(paused);
}

export async function setConversationChatbotPause(args: {
  tenantId: string;
  conversationId: string;
  userId: string;
  role: UserRole;
  chatAccess?: ChatAccess | null;
  paused: boolean;
  /** Pause for this many minutes, then resume on its own. Omit to pause until resumed. */
  forMinutes?: number;
}): Promise<{ id: string; chatbotPaused: boolean; chatbotPausedUntil: Date | null }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const chat = await tx.conversation.update({
        where: {
          id: args.conversationId,
          tenantId: args.tenantId,
          contact: { tenantId: args.tenantId },
          channel: "WHATSAPP",
          ...conversationAssignmentScope(args.role, args.userId, args.chatAccess),
        },
        data: {
          chatbotPaused: args.paused,
          chatbotPausedUntil: args.paused && args.forMinutes ? new Date(Date.now() + args.forMinutes * 60_000) : null,
        },
        select: {
          id: true, chatbotPaused: true, chatbotPausedUntil: true, contactId: true, isActive: true, wabaNumberId: true,
          wabaNumber: { select: { tenantId: true, isPrimary: true } },
        },
      });
      if (chat.chatbotPaused) {
        const isActivePrimary = chat.isActive && (!chat.wabaNumberId ||
          (chat.wabaNumber?.tenantId === args.tenantId && chat.wabaNumber.isPrimary));
        await tx.flowRun.updateMany({
          where: {
            tenantId: args.tenantId,
            status: { in: ["RUNNING", "WAITING"] },
            OR: [
              { conversationId: chat.id },
              ...(isActivePrimary ? [{ conversationId: null, contactId: chat.contactId }] : []),
            ],
          },
          data: { status: "ABORTED", resumeAt: null, completedAt: new Date(), error: CHATBOT_PAUSED_REASON },
        });
      }
      return { id: chat.id, chatbotPaused: chat.chatbotPaused, chatbotPausedUntil: chat.chatbotPausedUntil };
    });
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "P2025") {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp conversation not found.");
    }
    throw error;
  }
}
