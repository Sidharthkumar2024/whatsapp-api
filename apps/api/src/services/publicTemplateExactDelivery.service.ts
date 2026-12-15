import type { PrismaClient } from "@prisma/client";
import type { WebhookEvent } from "./webhook.service";
import { MessageStatus } from "@nexaflow/shared";
import { resolveDeliveryStatus } from "./whatsappDeliveryStatus.service";
type Db = Pick<PrismaClient, "wabaNumber" | "publicExactTemplateAttempt" | "publicExactDeliveryEvidence">;
type Emit = (tenantId: string, event: WebhookEvent, data: Record<string, unknown>) => Promise<boolean>;
const rank: Record<string, number> = { SENT: 1, DELIVERED: 2, READ: 3, FAILED: 1 };
export function metaExactEventTime(timestamp: unknown, now = new Date()): Date | null { if (typeof timestamp !== "string" || !/^\d{10}$/u.test(timestamp)) return null; const at = new Date(Number(timestamp) * 1000); return Number.isFinite(+at) && +at > 0 && +at <= +now + 60_000 && +at >= +now - 30 * 86400_000 ? at : null; }
export function createExactDeliveryEvidenceService(db: Db, emit: Emit, now = () => new Date()) {
  return {
    async replay(input: { tenantId: string; numberId: string; providerMessageId: string }) {
      const [evidence, attempts] = await Promise.all([db.publicExactDeliveryEvidence.findUnique({ where: { tenantId_numberId_providerMessageId: input } }), db.publicExactTemplateAttempt.findMany({ where: { ...input, status: { in: ["SENDING", "ACCEPTED", "UNCERTAIN"] } }, select: { apiKeyId: true, clientEventId: true }, take: 2 })]); if (!evidence) return false; if (attempts.length !== 1) { await db.publicExactDeliveryEvidence.updateMany({ where: { id: evidence.id, tenantId: input.tenantId, numberId: input.numberId }, data: { nextReplayAt: new Date(+now() + 60_000) } }); return false; }
      const handedOff = await emit(input.tenantId, "MESSAGE_STATUS", { providerMessageId: input.providerMessageId, status: evidence.status, at: evidence.occurredAt.toISOString(), exactCorrelation: { contract: "NEXADLY_NUMBER_EVENT_V1", numberId: input.numberId, apiKeyId: attempts[0].apiKeyId, clientEventId: attempts[0].clientEventId, relatedProviderMessageId: input.providerMessageId } });
      await db.publicExactDeliveryEvidence.updateMany({ where: { id: evidence.id, tenantId: input.tenantId, numberId: input.numberId, status: evidence.status }, data: { ...(handedOff ? { enqueuedStatus: evidence.status } : {}), nextReplayAt: new Date(+now() + (handedOff ? 86400_000 : 60_000)) } }); return handedOff;
    },
    /** Called only inside the already signature-verified Meta webhook path. */
    async record(input: { wabaId: string; phoneNumberId: string; providerMessageId: string; status: string; timestamp: string }) {
      const at = metaExactEventTime(input.timestamp, now()), status = input.status.toUpperCase(); if (!at || !rank[status] || !/^wamid\.[A-Za-z0-9_+\/=.-]{1,500}$/u.test(input.providerMessageId)) return false;
      const numbers = await db.wabaNumber.findMany({ where: { phoneNumberId: input.phoneNumberId, status: "ACTIVE", OR: [{ wabaId: input.wabaId }, { isPrimary: true, wabaId: null, tenant: { wabaId: input.wabaId } }] }, select: { id: true, tenantId: true }, take: 2 }); if (numbers.length !== 1) return false; const scope = { tenantId: numbers[0].tenantId, numberId: numbers[0].id }, selector = { ...scope, providerMessageId: input.providerMessageId };
      // A signed receipt for an unrelated sender does not create a journal.
      // Pending attempts cover the race before Meta returns its accepted ID.
      const eligible = await db.publicExactTemplateAttempt.findFirst({ where: { ...scope, OR: [{ providerMessageId: input.providerMessageId, status: { in: ["SENDING", "ACCEPTED", "UNCERTAIN"] } }, { status: "SENDING", createdAt: { gte: new Date(+now() - 120_000) } }] }, select: { id: true } }); if (!eligible) return false;
      let saved = await db.publicExactDeliveryEvidence.upsert({ where: { tenantId_numberId_providerMessageId: selector }, create: { ...selector, status, occurredAt: at }, update: {} });
      for (let retries = 0; ; retries++) { const next = resolveDeliveryStatus(saved.status as MessageStatus, status as MessageStatus); if (next === saved.status) break; const moved = await db.publicExactDeliveryEvidence.updateMany({ where: { id: saved.id, ...scope, status: saved.status }, data: { status: next, occurredAt: at, enqueuedStatus: null, nextReplayAt: now() } }); if (moved.count === 1) break; if (retries >= 3) throw Error("Exact delivery evidence changed concurrently"); saved = await db.publicExactDeliveryEvidence.findUniqueOrThrow({ where: { tenantId_numberId_providerMessageId: selector } }); }
      const old = await db.publicExactDeliveryEvidence.findMany({ where: { ...scope, updatedAt: { lt: new Date(+now() - 7 * 86400_000) } }, select: { id: true }, take: 100 }); if (old.length) await db.publicExactDeliveryEvidence.deleteMany({ where: { ...scope, id: { in: old.map(row => row.id) } } });
      // Durable evidence exists before any subscription transport starts.
      void this.replay(selector).catch(() => undefined); return true;
    },
    async replayBatch(limit = 20) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw Error("Exact replay batch invalid"); const rows = await db.publicExactDeliveryEvidence.findMany({ where: { nextReplayAt: { lte: now() }, createdAt: { gte: new Date(+now() - 7 * 86400_000) }, OR: ["SENT", "DELIVERED", "READ", "FAILED"].map(status => ({ status, OR: [{ enqueuedStatus: null }, { enqueuedStatus: { not: status } }] })) }, orderBy: [{ nextReplayAt: "asc" }, { id: "asc" }], take: limit }); let handled = 0;
      for (const row of rows) { try { if (await this.replay({ tenantId: row.tenantId, numberId: row.numberId, providerMessageId: row.providerMessageId })) handled++; } catch { await db.publicExactDeliveryEvidence.updateMany({ where: { id: row.id, tenantId: row.tenantId, numberId: row.numberId }, data: { nextReplayAt: new Date(+now() + 60_000) } }); } } return { inspected: rows.length, handled };
    },
  };
}
