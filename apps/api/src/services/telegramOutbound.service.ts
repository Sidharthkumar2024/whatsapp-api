import { createHash, randomUUID } from "node:crypto";
import { prisma, type TelegramOutbound } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken } from "../lib/tokenCrypto";
import { channelProviderMessageId } from "../lib/channelMessageIdentity";
import { telegramSendMessage, type TelegramRequestGuard } from "./telegramBotApi.service";
import { telegramActor, assertTelegramActorCurrent, type TelegramScope } from "./telegramAccess.service";
import { assertChannelAvailable } from "./channelAvailability.service";
import { auditTelegram, type TelegramAuditMeta } from "./telegramAudit.service";
import { emitToConversation } from "../lib/realtime";

const fail = (message: string, status = 409) => new ApiError(status === 404 ? ErrorCodes.NOT_FOUND : status === 403 ? ErrorCodes.FORBIDDEN : ErrorCodes.CONFLICT, status, message);
export const telegramOutboundSelect = { id: true, connectionId: true, destinationId: true, conversationId: true, source: true, body: true, scheduledAt: true, status: true, revision: true, attempts: true, nextAttemptAt: true, providerMessageId: true, failureReason: true, createdAt: true, sentAt: true, updatedAt: true } as const;
export async function telegramDestination(scope: TelegramScope, id: string, mode: "read" | "reply" = "reply", allowDisabled = false) {
  const actor = await telegramActor(scope, mode, prisma, allowDisabled);
  const destination = await prisma.telegramChatDestination.findFirst({ where: { id, tenantId: scope.tenantId, conversation: { tenantId: scope.tenantId, channel: "TELEGRAM", AND: actor.conditions } }, include: { connection: true, conversation: { include: { contact: { select: { optedOut: true } } } } } });
  if (!destination || !destination.conversation) throw fail("Telegram destination not found.", 404);
  if (mode === "reply" && (destination.type !== "PRIVATE" || destination.status !== "AUTHORIZED" || destination.connection.status !== "ACTIVE" || destination.conversation.contact.optedOut)) throw fail("Only an authorized, observed private chat on an active bot can receive text.", 403);
  await assertTelegramActorCurrent(scope, actor, mode, prisma, allowDisabled);
  return { actor, destination };
}
export async function listTelegramDestinations(scope: TelegramScope) {
  const actor = await telegramActor(scope, "read", prisma, true);
  const rows = await prisma.telegramChatDestination.findMany({ where: { tenantId: scope.tenantId, conversation: { tenantId: scope.tenantId, channel: "TELEGRAM", AND: actor.conditions } }, select: { id: true, connectionId: true, chatId: true, title: true, type: true, status: true, revision: true, conversationId: true, lastObservedAt: true, connection: { select: { status: true, displayName: true } } }, orderBy: { lastObservedAt: "desc" }, take: 100 });
  await assertTelegramActorCurrent(scope, actor, "read", prisma, true);
  return { destinations: rows.map(row => ({ ...row, canSend: actor.features.channelTelegram && actor.canReply && row.type === "PRIVATE" && row.status === "AUTHORIZED" && row.connection.status === "ACTIVE" })) };
}
export async function listTelegramOutbounds(scope: TelegramScope, from: Date, to: Date) {
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || +to <= +from || +to - +from > 93 * 86400000) throw fail("Choose a date range of up to 93 days.", 400);
  const actor = await telegramActor(scope, "read", prisma, true);
  const outbounds = await prisma.telegramOutbound.findMany({ where: { tenantId: scope.tenantId, conversation: { channel: "TELEGRAM", AND: actor.conditions }, OR: [{ scheduledAt: { gte: from, lt: to } }, { scheduledAt: null, createdAt: { gte: from, lt: to } }] }, select: telegramOutboundSelect, orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }], take: 501 });
  if (outbounds.length > 500) throw fail("Narrow the date range to view up to 500 Telegram messages.", 400);
  await assertTelegramActorCurrent(scope, actor, "read", prisma, true);
  return { outbounds };
}
export interface TelegramOutboundInput { destinationId: string; body: string; requestKey: string; scheduledAt?: Date | null; draft?: boolean; acknowledgeUnknownId?: string }
function validate(input: TelegramOutboundInput) {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(input.requestKey) || !input.body.trim() || input.body.length > 4096) throw fail("Enter plain text up to 4,096 characters and a stable request ID.", 400);
  if (input.scheduledAt && (!Number.isFinite(+input.scheduledAt) || +input.scheduledAt <= Date.now() || +input.scheduledAt > Date.now() + 365 * 86400000)) throw fail("Choose a future time within one year.", 400);
}
export async function createTelegramOutbound(scope: TelegramScope, input: TelegramOutboundInput, meta?: TelegramAuditMeta) {
  validate(input);
  const { actor, destination } = await telegramDestination(scope, input.destinationId);
  const requestHash = createHash("sha256").update(JSON.stringify([input.destinationId, input.body, input.scheduledAt?.toISOString() ?? null, !!input.draft, scope.userId, input.acknowledgeUnknownId ?? null])).digest("hex");
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`telegram-outbound:${scope.tenantId}:${input.requestKey}`}, 0))`;
    await assertTelegramActorCurrent(scope, actor, "reply", tx);
    const current = await tx.telegramChatDestination.findFirst({ where: { id: destination.id, tenantId: scope.tenantId, revision: destination.revision, status: "AUTHORIZED", conversation: { tenantId: scope.tenantId, channel: "TELEGRAM", AND: actor.conditions }, connection: { status: "ACTIVE", credentialRevision: destination.connection.credentialRevision } }, select: { id: true } });
    if (!current) throw fail("The bot or destination changed before saving.");
    const replay = await tx.telegramOutbound.findUnique({ where: { tenantId_requestKey: { tenantId: scope.tenantId, requestKey: input.requestKey } }, select: { ...telegramOutboundSelect, requestHash: true } });
    if (replay) { if (replay.requestHash !== requestHash) throw fail("This request ID was used for different content."); const { requestHash: _hash, ...safe } = replay; return safe; }
    const uncertain = await tx.telegramOutbound.findFirst({ where: { tenantId: scope.tenantId, conversationId: destination.conversationId!, status: { in: ["UNKNOWN", "SENDING"] } }, select: { id: true, status: true }, orderBy: { createdAt: "desc" } });
    if (uncertain && (uncertain.status === "SENDING" || input.acknowledgeUnknownId !== uncertain.id)) throw fail("A previous Telegram send is pending or uncertain. Check Telegram and explicitly acknowledge that message before a new send.");
    const value = await tx.telegramOutbound.create({ data: { tenantId: scope.tenantId, connectionId: destination.connectionId, destinationId: destination.id, conversationId: destination.conversationId!, source: input.scheduledAt ? "SCHEDULED" : "MANUAL", sourceId: input.acknowledgeUnknownId ? `reviewed:${input.acknowledgeUnknownId}` : null, actorUserId: scope.userId, requestKey: input.requestKey, requestHash, body: input.body, scheduledAt: input.scheduledAt ?? null, status: input.draft ? "DRAFT" : "SCHEDULED", credentialRevision: destination.connection.credentialRevision, destinationRevision: destination.revision }, select: telegramOutboundSelect });
    await auditTelegram(tx, scope, "outbound_create", value.id, meta); return value;
  });
}
export async function updateTelegramOutbound(scope: TelegramScope, id: string, revision: number, input: { body: string; scheduledAt: Date | null; draft?: boolean }, meta?: TelegramAuditMeta) {
  const initialActor = await telegramActor(scope, "reply");
  validate({ ...input, destinationId: "", requestKey: "validation" });
  const row = await prisma.telegramOutbound.findFirst({ where: { id, tenantId: scope.tenantId } });
  if (!row) throw fail("Telegram message not found.", 404);
  const { actor, destination } = await telegramDestination(scope, row.destinationId);
  await assertTelegramActorCurrent(scope, actor, "reply");
  return prisma.$transaction(async tx => {
  await assertTelegramActorCurrent(scope, initialActor, "reply", tx);
  const changed = await tx.telegramOutbound.updateMany({ where: { id, tenantId: scope.tenantId, revision, status: { in: ["DRAFT", "SCHEDULED"] }, conversation: { tenantId: scope.tenantId, channel: "TELEGRAM", AND: initialActor.conditions }, source: { in: ["MANUAL", "SCHEDULED"] } }, data: { body: input.body, scheduledAt: input.scheduledAt, status: input.draft ? "DRAFT" : "SCHEDULED", actorUserId: scope.userId, credentialRevision: destination.connection.credentialRevision, destinationRevision: destination.revision, revision: { increment: 1 }, failureReason: null } });
  if (!changed.count) throw fail("This message changed or was already claimed. Your draft is kept.");
  await auditTelegram(tx, scope, "outbound_update", id, meta);
  return tx.telegramOutbound.findFirst({ where: { id, tenantId: scope.tenantId }, select: telegramOutboundSelect });
  });
}
export async function cancelTelegramOutbound(scope: TelegramScope, id: string, revision: number, meta?: TelegramAuditMeta) {
  const initialActor = await telegramActor(scope, "reply", prisma, true);
  const row = await prisma.telegramOutbound.findFirst({ where: { id, tenantId: scope.tenantId } });
  if (!row) throw fail("Telegram message not found.", 404);
  await telegramDestination(scope, row.destinationId, "read", true);
  const actor = await telegramActor(scope, "reply", prisma, true); await assertTelegramActorCurrent(scope, actor, "reply", prisma, true);
  return prisma.$transaction(async tx => {
  await assertTelegramActorCurrent(scope, initialActor, "reply", tx, true);
  const changed = await tx.telegramOutbound.updateMany({ where: { id, tenantId: scope.tenantId, revision, conversation: { tenantId: scope.tenantId, channel: "TELEGRAM", AND: initialActor.conditions }, status: { in: ["DRAFT", "SCHEDULED"] } }, data: { status: "CANCELLED", revision: { increment: 1 } } });
  if (!changed.count) throw fail("This message was already claimed or changed and cannot be cancelled.");
  await auditTelegram(tx, scope, "outbound_cancel", id, meta);
  return { cancelled: true };
  });
}
async function dispatchContext(row: TelegramOutbound, nativeGuard?: TelegramRequestGuard) {
  await assertChannelAvailable("TELEGRAM", row.tenantId);
  const destination = await prisma.telegramChatDestination.findFirst({ where: { id: row.destinationId, tenantId: row.tenantId, connectionId: row.connectionId, conversationId: row.conversationId, revision: row.destinationRevision, type: "PRIVATE", status: "AUTHORIZED", connection: { status: "ACTIVE", credentialRevision: row.credentialRevision }, conversation: { channel: "TELEGRAM", tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, contact: { optedOut: false } } }, include: { connection: true } });
  if (!destination) throw fail("The original Telegram bot or destination is no longer authorized.");
  const uncertain = await prisma.telegramOutbound.findFirst({ where: { tenantId: row.tenantId, conversationId: row.conversationId, id: { not: row.id }, status: "UNKNOWN" }, select: { id: true }, orderBy: { createdAt: "desc" } });
  if (uncertain && row.sourceId !== `reviewed:${uncertain.id}`) throw fail("A previous Telegram send is uncertain. Review Telegram before starting another send.");
  if (row.source === "AI" || row.source === "FLOW") { if (!nativeGuard) throw fail("An active native reply guard is required."); await nativeGuard(); }
  else { if (!row.actorUserId) throw fail("The requesting operator is unavailable.", 403); await telegramDestination({ tenantId: row.tenantId, userId: row.actorUserId }, row.destinationId); }
  return destination;
}
export async function dispatchTelegramOutbound(tenantId: string, id: string, nativeGuard?: TelegramRequestGuard) {
  const claimToken = randomUUID(), now = new Date();
  const claimed = await prisma.telegramOutbound.updateMany({ where: { id, tenantId, status: "SCHEDULED", AND: [{ OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] }, { OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }] }, data: { status: "SENDING", claimToken, claimedAt: now, attempts: { increment: 1 }, revision: { increment: 1 } } });
  if (!claimed.count) return;
  const row = await prisma.telegramOutbound.findFirst({ where: { id, tenantId, claimToken, status: "SENDING" } });
  if (!row) return;
  let attempted = false;
  const where = { id, tenantId, status: "SENDING" as const, claimToken };
  try {
    const destination = await dispatchContext(row, nativeGuard);
    const guard = async () => {
      const still = await prisma.telegramOutbound.findFirst({ where, select: { id: true } });
      if (!still) throw fail("The Telegram send claim changed.");
      await dispatchContext(row, nativeGuard); attempted = true;
    };
    const result = await telegramSendMessage({ token: decryptToken(destination.connection.encryptedToken), botId: destination.connection.botId }, { chatId: destination.chatId, text: row.body }, guard);
    if (result.status === "rejected" && result.reason === "RATE_LIMITED" && result.retryAfterSeconds && row.attempts < 3 && (row.source === "MANUAL" || row.source === "SCHEDULED")) {
      await prisma.telegramOutbound.updateMany({ where, data: { status: "SCHEDULED", nextAttemptAt: new Date(Date.now() + result.retryAfterSeconds * 1000), claimToken: null, failureReason: "Telegram rate limited this send. Waiting for its confirmed retry interval." } }); return;
    }
    const status = result.status === "accepted" ? "SENT" as const : result.status === "unknown" ? "UNKNOWN" as const : "FAILED" as const;
    const reason = status === "SENT" ? null : status === "UNKNOWN" ? "Telegram delivery is uncertain. Check the chat before creating another send; this message will not be resent automatically." : "Telegram rejected this message or its authorization changed.";
    await prisma.$transaction(async tx => {
      const changed = await tx.telegramOutbound.updateMany({ where, data: { status, failureReason: reason, providerMessageId: result.status === "accepted" ? result.value.messageId : null, sentAt: status === "SENT" ? new Date() : null, nextAttemptAt: null } });
      if (!changed.count) throw fail("The Telegram send result could not be saved.");
      if (row.source === "MANUAL" || row.source === "SCHEDULED") {
        const message = await tx.message.create({ data: { conversationId: row.conversationId, direction: "OUTBOUND", status: status === "SENT" ? "SENT" : "FAILED", content: row.body, inboxHumanReply: true, failureReason: reason, metaMessageId: result.status === "accepted" ? channelProviderMessageId(tenantId, "TELEGRAM", row.connectionId, `out:${destination.chatId}:${result.value.messageId}`) : null, nativePayload: { telegramOutboundId: id, deliveryState: status } } });
        await tx.telegramOutbound.updateMany({ where: { id, tenantId }, data: { inboxMessageId: message.id } });
        if (status === "SENT") await tx.conversation.updateMany({ where: { id: row.conversationId, tenantId }, data: { lastMessageAt: message.createdAt, lastOutboundAt: message.createdAt } });
      }
    });
    emitToConversation(tenantId, row.conversationId, "message:received", { conversationId: row.conversationId });
    if (status === "UNKNOWN") await (await import("./telegramNative.service")).telegramUnknownHandoff(tenantId, row.conversationId);
  } catch {
    await prisma.telegramOutbound.updateMany({ where, data: { status: attempted ? "UNKNOWN" : "FAILED", failureReason: attempted ? "Send outcome could not be saved. Check Telegram before another attempt; no automatic retry will occur." : "The original operator, bot or chat is no longer authorized." } });
    if (attempted) await (await import("./telegramNative.service")).telegramUnknownHandoff(tenantId, row.conversationId);
  }
}
export async function sendTelegramInboxText(scope: TelegramScope, conversationId: string, body: string) {
  const actor = await telegramActor(scope, "reply");
  const destination = await prisma.telegramChatDestination.findFirst({ where: { tenantId: scope.tenantId, conversationId, conversation: { channel: "TELEGRAM", AND: actor.conditions } }, select: { id: true } });
  if (!destination) throw fail("This Telegram thread has no authorized bot destination.", 404);
  const row = await createTelegramOutbound(scope, { destinationId: destination.id, body, requestKey: randomUUID() });
  await dispatchTelegramOutbound(scope.tenantId, row.id);
  const outcome = await prisma.telegramOutbound.findFirst({ where: { id: row.id, tenantId: scope.tenantId }, include: { conversation: { include: { contact: true } } } });
  if (!outcome || outcome.status !== "SENT" || !outcome.inboxMessageId) throw fail(outcome?.failureReason ?? "Telegram did not confirm this send.", 502);
  const message = await prisma.message.findUniqueOrThrow({ where: { id: outcome.inboxMessageId } });
  return { message, metaMessageId: message.metaMessageId ?? "", conversation: outcome.conversation };
}
export async function reconcileTelegramSends(now = new Date()) {
  const stale = await prisma.telegramOutbound.findMany({ where: { status: "SENDING", claimedAt: { lt: new Date(+now - 30 * 60000) } }, select: { id: true, tenantId: true, conversationId: true, claimToken: true }, take: 50 });
  for (const row of stale) {
    const changed = await prisma.telegramOutbound.updateMany({ where: { id: row.id, tenantId: row.tenantId, status: "SENDING", claimToken: row.claimToken }, data: { status: "UNKNOWN", failureReason: "Dispatch was interrupted. Check Telegram before a new send; this message will not be replayed." } });
    if (changed.count) await (await import("./telegramNative.service")).telegramUnknownHandoff(row.tenantId, row.conversationId);
  }
}
// Internal native factories must supply a stable source ID and a fresh guard;
// public API input never chooses source or actor identity.
export async function sendTelegramNativeText(input: { tenantId: string; connectionId: string; conversationId: string; source: "AI" | "FLOW"; sourceId: string; body: string; beforeSend: TelegramRequestGuard }) {
  if (!input.body.trim() || input.body.length > 4096 || !input.sourceId) return { ok: false, outcome: "not_sent", error: "Telegram supports plain text up to 4,096 characters." };
  await input.beforeSend();
  const destination = await prisma.telegramChatDestination.findFirst({ where: { tenantId: input.tenantId, connectionId: input.connectionId, conversationId: input.conversationId, status: "AUTHORIZED", type: "PRIVATE" }, include: { connection: true } });
  if (!destination) return { ok: false, outcome: "not_sent", error: "The Telegram destination is unavailable." };
  const requestKey = `native_${createHash("sha256").update(JSON.stringify([input.source, input.sourceId])).digest("hex")}`;
  const requestHash = createHash("sha256").update(JSON.stringify([input.connectionId, destination.id, input.conversationId, input.body])).digest("hex");
  const row = await prisma.telegramOutbound.upsert({ where: { tenantId_requestKey: { tenantId: input.tenantId, requestKey } }, update: {}, create: { tenantId: input.tenantId, connectionId: input.connectionId, destinationId: destination.id, conversationId: input.conversationId, source: input.source, sourceId: input.sourceId, requestKey, requestHash, body: input.body, status: "SCHEDULED", credentialRevision: destination.connection.credentialRevision, destinationRevision: destination.revision } });
  if (row.requestHash !== requestHash) return { ok: false, outcome: "not_sent", error: "The native Telegram reply identity changed." };
  await dispatchTelegramOutbound(input.tenantId, row.id, input.beforeSend);
  const result = await prisma.telegramOutbound.findFirst({ where: { id: row.id, tenantId: input.tenantId } });
  return result?.status === "SENT" ? { ok: true, messageId: result.providerMessageId ? channelProviderMessageId(input.tenantId, "TELEGRAM", input.connectionId, `out:${destination.chatId}:${result.providerMessageId}`) : undefined, outcome: "sent" } : { ok: false, error: result?.failureReason ?? "Telegram did not confirm this send.", outcome: result?.status === "UNKNOWN" || result?.status === "SENDING" ? "unknown" : "not_sent" };
}
