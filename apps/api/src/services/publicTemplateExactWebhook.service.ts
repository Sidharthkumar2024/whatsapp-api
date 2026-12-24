import type { PrismaClient } from "@prisma/client";

type ReadDb = Pick<PrismaClient, "publicExactTemplateAttempt" | "message">;
export type ExactWebhookCorrelation = { contract: "NEXADLY_NUMBER_EVENT_V1"; numberId: string; apiKeyId: string; clientEventId: string; relatedProviderMessageId: string };

/** Additive evidence for the existing tenant-subscription HMAC webhook. Only
 * recorded exact sends on this number qualify; a caller-provided event/name
 * is never an inbound routing authority. */
export async function exactTemplateWebhookCorrelation(db: ReadDb, input: { tenantId: string; numberId: string | null; providerMessageId: string; messageId: string }): Promise<ExactWebhookCorrelation | null> {
  if (!input.numberId || !input.providerMessageId || !input.messageId) return null;
  const rows = await db.publicExactTemplateAttempt.findMany({ where: { tenantId: input.tenantId, numberId: input.numberId, providerMessageId: input.providerMessageId, status: { in: ["SENDING", "ACCEPTED", "UNCERTAIN"] }, OR: [{ messageId: input.messageId }, { messageId: null }] }, select: { apiKeyId: true, clientEventId: true }, take: 2 });
  if (rows.length !== 1) return null;
  return { contract: "NEXADLY_NUMBER_EVENT_V1", numberId: input.numberId, apiKeyId: rows[0].apiKeyId, clientEventId: rows[0].clientEventId, relatedProviderMessageId: input.providerMessageId };
}

/** A quoted reply is bound only to its scoped outbound. An unquoted reply
 * follows the latest actual outbound in this conversation, even if that newer
 * outbound is not an exact send (then correlation deliberately returns null).
 * Meta reports whole seconds: inspect through that second's end, but never
 * attribute an unquoted reply to a same-second outbound with ambiguous order.
 * This prevents an old retention message claiming unrelated inbox replies. */
export async function exactTemplateReplyCorrelation(db: ReadDb, input: { tenantId: string; numberId: string | null; conversationId: string; inboundAt: Date; quotedProviderMessageId?: string | null }): Promise<ExactWebhookCorrelation | null> {
  if (!input.numberId || !Number.isFinite(+input.inboundAt)) return null;
  const secondStart = Math.floor(+input.inboundAt / 1000) * 1000;
  const cutoff = input.quotedProviderMessageId ? input.inboundAt : new Date(secondStart + 999);
  const outbound = await db.message.findFirst({ where: { conversationId: input.conversationId, conversation: { tenantId: input.tenantId, wabaNumberId: input.numberId }, direction: "OUTBOUND", createdAt: { lte: cutoff }, ...(input.quotedProviderMessageId ? { metaMessageId: input.quotedProviderMessageId } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, metaMessageId: true, createdAt: true } });
  if (!input.quotedProviderMessageId && outbound && (!(outbound.createdAt instanceof Date) || !Number.isFinite(+outbound.createdAt) || +outbound.createdAt >= secondStart)) return null;
  return outbound?.metaMessageId ? exactTemplateWebhookCorrelation(db, { tenantId: input.tenantId, numberId: input.numberId, providerMessageId: outbound.metaMessageId, messageId: outbound.id }) : null;
}
