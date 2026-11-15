import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// CSAT — capture + report. A customer submits a 1–5 rating (+ optional
// comment) for a conversation via a survey link; one response per
// conversation (upsert). The report aggregates score + response rate.
// =====================================================================

export interface CsatSummary {
  totalResponses: number;
  satisfactionScorePct: number; // % of responses rated >= 4
  responseRatePct: number; // responses / surveyable conversations
}

/** Pure: CSAT score (% satisfied) + response rate. Exported for tests. */
export function computeCsatSummary(totalResponses: number, satisfied: number, surveyable: number): CsatSummary {
  const satisfactionScorePct =
    totalResponses === 0 ? 0 : Math.round((satisfied / totalResponses) * 100);
  // A response rate can never exceed 100% — clamp the denominator up to the
  // number of responses in case the surveyable proxy undercounts.
  const denom = Math.max(surveyable, totalResponses);
  const responseRatePct = denom === 0 ? 0 : Math.round((totalResponses / denom) * 100);
  return { totalResponses, satisfactionScorePct, responseRatePct };
}

/** Record (or update) a customer's CSAT rating for a conversation. */
export async function submitCsat(
  conversationId: string,
  rating: number,
  comment: string | null,
): Promise<void> {
  const convo = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      tenantId: true,
      contact: { select: { name: true } },
      agent: { select: { id: true, name: true } },
    },
  });
  if (!convo) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }
  await prisma.csatResponse.upsert({
    where: { conversationId },
    create: {
      tenantId: convo.tenantId,
      conversationId,
      contactName: convo.contact?.name ?? null,
      agentId: convo.agent?.id ?? null,
      agentName: convo.agent?.name ?? null,
      rating,
      comment,
    },
    update: {
      rating,
      comment,
      agentId: convo.agent?.id ?? null,
      agentName: convo.agent?.name ?? null,
    },
  });
}

export interface CsatRow {
  contactName: string | null;
  agentName: string | null;
  rating: number;
  comment: string | null;
  at: string;
}

export async function getCsatReport(
  tenantId: string,
  since: Date,
): Promise<CsatSummary & { rows: CsatRow[] }> {
  const where = { tenantId, createdAt: { gte: since } };
  const [responses, ratings, surveyable] = await Promise.all([
    prisma.csatResponse.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
      select: { contactName: true, agentName: true, rating: true, comment: true, createdAt: true },
    }),
    prisma.csatResponse.groupBy({ by: ["rating"], where, _count: { _all: true } }),
    prisma.conversation.count({
      where: { tenantId, isActive: false, updatedAt: { gte: since } },
    }),
  ]);
  let totalResponses = 0;
  let satisfied = 0;
  for (const { rating, _count } of ratings) {
    totalResponses += _count._all;
    if (rating >= 4) satisfied += _count._all;
  }
  return {
    ...computeCsatSummary(totalResponses, satisfied, surveyable),
    rows: responses.map((r) => ({
      contactName: r.contactName,
      agentName: r.agentName,
      rating: r.rating,
      comment: r.comment,
      at: r.createdAt.toISOString(),
    })),
  };
}
