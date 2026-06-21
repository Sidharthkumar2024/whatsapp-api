import { prisma } from "@nexaflow/db";

// =====================================================================
// Reports → Bot. Derived from existing signals (no dedicated BotRun model):
//   conversations  = conversations with >=1 AI-generated (bot) message
//   totalResponses = AI-generated messages sent
//   handoff        = a bot conversation that ended up with a human agent
//   resolution     = a bot conversation closed (inactive) with no agent
// computeBotSummary is pure + tested. When explicit bot-run outcome tracking
// lands, swap the inference for real RESOLVED/HANDED_OFF states.
// =====================================================================

export interface BotSummary {
  conversations: number;
  totalResponses: number;
  resolutionCount: number;
  handoffCount: number;
  resolutionRatePct: number;
  handoffRatePct: number;
}

/** Pure: roll up bot conversation outcomes into counts + rates. */
export function computeBotSummary(
  convos: { agentId: string | null; isActive: boolean }[],
  totalResponses: number,
): BotSummary {
  const conversations = convos.length;
  const handoffCount = convos.filter((c) => c.agentId !== null).length;
  const resolutionCount = convos.filter((c) => c.agentId === null && !c.isActive).length;
  const pct = (n: number) => (conversations === 0 ? 0 : Math.round((n / conversations) * 100));
  return {
    conversations,
    totalResponses: Math.max(0, totalResponses),
    resolutionCount,
    handoffCount,
    resolutionRatePct: pct(resolutionCount),
    handoffRatePct: pct(handoffCount),
  };
}

export async function getBotReport(tenantId: string, since: Date): Promise<BotSummary> {
  const botMsgs = await prisma.message.findMany({
    where: { aiGenerated: true, createdAt: { gte: since }, conversation: { tenantId } },
    select: { conversationId: true },
  });
  const totalResponses = botMsgs.length;
  const ids = [...new Set(botMsgs.map((m) => m.conversationId))];
  const convos = ids.length
    ? await prisma.conversation.findMany({
        where: { id: { in: ids }, tenantId },
        select: { agentId: true, isActive: true },
      })
    : [];
  return computeBotSummary(convos, totalResponses);
}
