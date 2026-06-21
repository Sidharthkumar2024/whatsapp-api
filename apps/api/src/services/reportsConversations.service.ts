import { prisma } from "@nexaflow/db";

// =====================================================================
// Reports → Conversations. Volume + responsiveness over a window:
// conversations started, messages in/out, average first-response time, and
// resolved count (isActive=false as the current "resolved" proxy).
// =====================================================================

export interface ConversationsReport {
  conversations: number;
  messagesReceived: number;
  messagesSent: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
}

/** Pure: round a Prisma _avg (number | null) to whole seconds. */
export function roundAvgSeconds(avg: number | null | undefined): number | null {
  if (avg === null || avg === undefined || !Number.isFinite(avg)) return null;
  return Math.round(avg);
}

export async function getConversationsReport(
  tenantId: string,
  since: Date,
): Promise<ConversationsReport> {
  const inWindow = { gte: since };
  const [conversations, messagesReceived, messagesSent, frt, resolutionCount] =
    await Promise.all([
      prisma.conversation.count({ where: { tenantId, createdAt: inWindow } }),
      prisma.message.count({
        where: { direction: "INBOUND", createdAt: inWindow, conversation: { tenantId } },
      }),
      prisma.message.count({
        where: { direction: "OUTBOUND", createdAt: inWindow, conversation: { tenantId } },
      }),
      prisma.conversation.aggregate({
        _avg: { firstResponseSeconds: true },
        where: { tenantId, firstResponseSeconds: { not: null }, createdAt: inWindow },
      }),
      prisma.conversation.count({
        where: { tenantId, isActive: false, updatedAt: inWindow },
      }),
    ]);
  return {
    conversations,
    messagesReceived,
    messagesSent,
    avgFirstResponseSeconds: roundAvgSeconds(frt._avg.firstResponseSeconds),
    resolutionCount,
  };
}
