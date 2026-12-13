import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ExactWebhookCorrelation } from "./publicTemplateExactWebhook.service";
import type { WebhookEvent } from "./webhook.service";
type Emit = (tenantId: string, event: WebhookEvent, payload: Record<string, unknown>) => Promise<boolean>;
export type ExactInboundLink = ExactWebhookCorrelation & { occurredAt: Date; recipientE164: string };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
/** Called only inside the existing scoped inbound Message transaction. */
export async function persistExactInboundLink(tx: Prisma.TransactionClient, input: { tenantId: string; numberId: string; providerMessageId: string; sourceMessageId: string; link: ExactInboundLink }) {
  const { link } = input; if (link.contract !== "NEXADLY_NUMBER_EVENT_V1" || link.numberId !== input.numberId || !/^\+[1-9]\d{7,14}$/u.test(link.recipientE164) || !/^wamid\.[A-Za-z0-9_+\/=.-]{1,500}$/u.test(input.providerMessageId) || !Number.isFinite(+link.occurredAt)) throw Error("Exact inbound linkage invalid");
  await tx.publicExactInboundEvidence.createMany({ data: [{ tenantId: input.tenantId, numberId: input.numberId, apiKeyId: link.apiKeyId, clientEventId: link.clientEventId, providerMessageId: input.providerMessageId, relatedProviderMessageId: link.relatedProviderMessageId, sourceMessageId: input.sourceMessageId, recipientHash: hash(link.recipientE164), occurredAt: link.occurredAt }], skipDuplicates: true });
}
export function createExactInboundEvidenceService(db: Pick<PrismaClient, "publicExactInboundEvidence" | "publicExactTemplateAttempt" | "message">, emit: Emit, now = () => new Date()) {
  return {
    async replayBatch(limit = 10, source?: { tenantId: string; numberId: string; providerMessageId: string }) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Error("Exact inbound batch invalid"); const rows = await db.publicExactInboundEvidence.findMany({ where: { ...source, enqueuedAt: null, nextReplayAt: { lte: now() }, createdAt: { gte: new Date(+now() - 7 * 86400_000) } }, orderBy: [{ nextReplayAt: "asc" }, { id: "asc" }], take: limit }); let handled = 0;
      for (const row of rows) { try { const [attempt, message] = await Promise.all([db.publicExactTemplateAttempt.findFirst({ where: { tenantId: row.tenantId, numberId: row.numberId, apiKeyId: row.apiKeyId, clientEventId: row.clientEventId, providerMessageId: row.relatedProviderMessageId, status: { in: ["SENDING", "ACCEPTED", "UNCERTAIN"] } }, select: { id: true } }), db.message.findFirst({ where: { id: row.sourceMessageId, metaMessageId: row.providerMessageId, direction: "INBOUND", conversation: { tenantId: row.tenantId, wabaNumberId: row.numberId } }, select: { id: true, conversationId: true, content: true, conversation: { select: { contactId: true, contact: { select: { phoneNumber: true } } } } } })]);
          const raw = message?.conversation.contact.phoneNumber ?? "", phone = raw.startsWith("+") ? raw : `+${raw}`; if (!attempt || !message || !/^\+[1-9]\d{7,14}$/u.test(phone) || hash(phone) !== row.recipientHash || +row.occurredAt > +now() + 60_000) { await db.publicExactInboundEvidence.updateMany({ where: { id: row.id, tenantId: row.tenantId, numberId: row.numberId, enqueuedAt: null }, data: { nextReplayAt: new Date(+now() + 300_000) } }); continue; }
          const queued = await emit(row.tenantId, "MESSAGE_RECEIVED", { messageId: message.id, conversationId: message.conversationId, contactId: message.conversation.contactId, providerMessageId: row.providerMessageId, phoneNumber: phone, content: message.content ?? "", createdAt: row.occurredAt.toISOString(), exactCorrelation: { contract: "NEXADLY_NUMBER_EVENT_V1", numberId: row.numberId, apiKeyId: row.apiKeyId, clientEventId: row.clientEventId, relatedProviderMessageId: row.relatedProviderMessageId } }); await db.publicExactInboundEvidence.updateMany({ where: { id: row.id, tenantId: row.tenantId, numberId: row.numberId, enqueuedAt: null }, data: { ...(queued ? { enqueuedAt: now() } : {}), nextReplayAt: new Date(+now() + 60_000) } }); if (queued) handled++;
        } catch { await db.publicExactInboundEvidence.updateMany({ where: { id: row.id, tenantId: row.tenantId, numberId: row.numberId, enqueuedAt: null }, data: { nextReplayAt: new Date(+now() + 60_000) } }); } }
      const old = await db.publicExactInboundEvidence.findMany({ where: { createdAt: { lt: new Date(+now() - 7 * 86400_000) } }, select: { id: true, tenantId: true, numberId: true }, take: 100 }); for (const row of old) await db.publicExactInboundEvidence.deleteMany({ where: row }); return { inspected: rows.length, handled };
    },
  };
}
