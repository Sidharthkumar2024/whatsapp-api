import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, type UserRole } from "@nexaflow/shared";
import { conversationAssignmentScope } from "./conversationAccess";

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
      ...(conversationId ? { id: conversationId } : {
        contactId: contactId!,
        isActive: true,
        // Visual flows without a thread send from the tenant's primary number.
        OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId, isPrimary: true } }],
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
  paused: boolean;
}): Promise<{ id: string; chatbotPaused: boolean }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const chat = await tx.conversation.update({
        where: {
          id: args.conversationId,
          tenantId: args.tenantId,
          contact: { tenantId: args.tenantId },
          channel: "WHATSAPP",
          ...conversationAssignmentScope(args.role, args.userId),
        },
        data: { chatbotPaused: args.paused },
        select: {
          id: true, chatbotPaused: true, contactId: true, isActive: true, wabaNumberId: true,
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
      return { id: chat.id, chatbotPaused: chat.chatbotPaused };
    });
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "P2025") {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp conversation not found.");
    }
    throw error;
  }
}
