// ============================================================================
// NPS surveys (Phase C — Birdeye survey parity, on WhatsApp).
//
// Flow: send a 0–10 ask → the customer replies with a number → the
// inbound handler calls captureNpsReply, which records the score,
// derives the category, and clears the pending marker. A follow-up free
// text within the same window is stored as the comment.
// ============================================================================

import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { sendConversationReply } from "./conversationSend.service";

export function npsCategory(score: number): "DETRACTOR" | "PASSIVE" | "PROMOTER" {
  if (score <= 6) return "DETRACTOR";
  if (score <= 8) return "PASSIVE";
  return "PROMOTER";
}

/** Parse a 0–10 score out of a reply, or null if it isn't one. Exported
 *  for tests + the inbound handler. */
export function parseNpsScore(text: string): number | null {
  const match = text.trim().match(/\b(10|[0-9])\b/);
  if (!match) return null;
  const n = Number(match[1]);
  return n >= 0 && n <= 10 ? n : null;
}

const DEFAULT_QUESTION =
  "On a scale of 0–10, how likely are you to recommend us to a friend or colleague? Just reply with a number.";

/**
 * Send the NPS ask to a conversation's contact and mark the contact as
 * awaiting a score. Goes through the full send pipeline (opt-out,
 * compliance, throttle, wallet debit).
 */
export async function sendNpsAsk(args: {
  tenantId: string;
  conversationId: string;
  question?: string;
  actorUserId?: string;
}): Promise<{ contactId: string; messageId: string }> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: args.conversationId, tenantId: args.tenantId },
    select: { id: true, contactId: true },
  });
  if (!conversation) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }

  const sent = await sendConversationReply({
    tenantId: args.tenantId,
    conversationId: conversation.id,
    body: args.question?.trim() || DEFAULT_QUESTION,
    actorUserId: args.actorUserId,
    reason: "NPS survey ask",
  });

  await prisma.contact.update({
    where: { id: conversation.contactId },
    data: { npsAskedAt: new Date() },
  });

  return { contactId: conversation.contactId, messageId: sent.message.id };
}

// How long after the ask an inbound number still counts as the NPS reply.
const NPS_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Called from the inbound path. If the contact is awaiting an NPS score
 * and the message parses as 0–10, record it and clear the marker.
 * Returns the captured response or null (not an NPS reply). Best-effort:
 * the caller ignores failures.
 */
export async function captureNpsReply(args: {
  tenantId: string;
  contactId: string;
  text: string;
}): Promise<{ score: number; category: string } | null> {
  const contact = await prisma.contact.findFirst({
    where: { id: args.contactId, tenantId: args.tenantId },
    select: { id: true, npsAskedAt: true },
  });
  if (!contact?.npsAskedAt) return null;
  if (Date.now() - contact.npsAskedAt.getTime() > NPS_REPLY_WINDOW_MS) {
    // Stale ask — clear it so an unrelated future number isn't captured.
    await prisma.contact.update({
      where: { id: contact.id },
      data: { npsAskedAt: null },
    });
    return null;
  }

  const score = parseNpsScore(args.text);
  if (score === null) return null;

  const category = npsCategory(score);
  await prisma.$transaction([
    prisma.npsResponse.create({
      data: {
        tenantId: args.tenantId,
        contactId: contact.id,
        score,
        category,
      },
    }),
    prisma.contact.update({
      where: { id: contact.id },
      data: { npsAskedAt: null },
    }),
  ]);
  return { score, category };
}

export interface NpsSummary {
  responses: number;
  promoters: number;
  passives: number;
  detractors: number;
  /** NPS = %promoters − %detractors, range −100..100. */
  nps: number | null;
}

export async function getNpsSummary(
  tenantId: string,
  sinceDays = 90,
): Promise<NpsSummary> {
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
  const grouped = await prisma.npsResponse.groupBy({
    by: ["category"],
    where: { tenantId, createdAt: { gte: since } },
    _count: { _all: true },
  });
  const count = (cat: string) =>
    grouped.find((g) => g.category === cat)?._count._all ?? 0;
  const promoters = count("PROMOTER");
  const passives = count("PASSIVE");
  const detractors = count("DETRACTOR");
  const total = promoters + passives + detractors;
  return {
    responses: total,
    promoters,
    passives,
    detractors,
    nps:
      total > 0
        ? Math.round(((promoters - detractors) / total) * 100)
        : null,
  };
}
