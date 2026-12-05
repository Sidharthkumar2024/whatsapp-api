import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { telegramSecretDigest } from "./telegramConnection.service";
import { ingestInboundChannelMessage } from "./channelIngest.service";
import { isChannelAvailable } from "./channelAvailability.service";

const integer = (v: unknown, signed = false) => typeof v === "number" && Number.isSafeInteger(v) && (signed ? v !== 0 : v >= 0) && Math.abs(v) <= 4503599627370495 ? String(v) : null;
const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
export interface TelegramInboundPayload { updateId: string; kind: "message" | "member" | "ignored"; chatId?: string; chatType?: "PRIVATE" | "GROUP" | "SUPERGROUP" | "CHANNEL"; messageId?: string; text?: string; date?: number; title?: string; username?: string; blocked?: boolean; memberBotId?: string; eligible?: boolean }
/** Retain only bounded fields required by ingestion, never arbitrary provider JSON. */
export function parseTelegramUpdate(input: unknown): TelegramInboundPayload {
  const update = object(input), updateId = integer(update.update_id);
  if (!updateId) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid Telegram update identity.");
  const member = object(update.my_chat_member), msg = object(update.message ?? update.channel_post), source = Object.keys(member).length ? member : msg;
  const chat = object(source.chat), chatId = integer(chat.id, true), type = typeof chat.type === "string" ? chat.type.toUpperCase() : "";
  const base: TelegramInboundPayload = { updateId, kind: "ignored" };
  if (!chatId || !["PRIVATE", "GROUP", "SUPERGROUP", "CHANNEL"].includes(type)) return base;
  const details = { chatId, chatType: type as TelegramInboundPayload["chatType"], title: String(chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(" ") ?? "Telegram chat").slice(0, 200), username: typeof chat.username === "string" ? chat.username.slice(0, 100) : undefined };
  if (Object.keys(member).length) {
    const status = object(member.new_chat_member).status;
    return { ...base, ...details, kind: "member", memberBotId: integer(object(member.new_chat_member).user && object(object(member.new_chat_member).user).id) ?? undefined, blocked: ["kicked", "left"].includes(String(status)) };
  }
  const messageId = integer(msg.message_id), date = typeof msg.date === "number" && Number.isSafeInteger(msg.date) && msg.date > 0 ? msg.date : undefined;
  const sender = object(msg.from);
  if (type === "PRIVATE" && (sender.is_bot !== false || integer(sender.id) !== chatId)) return { ...base, ...details };
  if (!messageId || !date || sender.is_bot === true || typeof msg.text !== "string" || !msg.text.trim() || msg.text.length > 4096) return { ...base, ...details };
  return { ...base, ...details, kind: "message", messageId, date, text: msg.text, eligible: type === "PRIVATE" };
}
export async function acceptTelegramWebhook(routeKey: string, suppliedSecret: unknown, raw: unknown) {
  if (typeof suppliedSecret !== "string" || suppliedSecret.length > 256 || !/^[A-Za-z0-9_-]{16,128}$/.test(routeKey)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Invalid Telegram webhook authentication.");
  const connection = await prisma.telegramBotConnection.findUnique({ where: { routeKey }, select: { id: true, tenantId: true, webhookSecretDigest: true, webhookEpoch: true, status: true } });
  const digest = telegramSecretDigest(suppliedSecret), expected = connection?.webhookSecretDigest ?? "0".repeat(64);
  if (!timingSafeEqual(Buffer.from(digest), Buffer.from(expected)) || !connection || connection.status !== "ACTIVE") throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Invalid Telegram webhook authentication.");
  const serialized = JSON.stringify(raw);
  if (Buffer.byteLength(serialized ?? "") > 128 * 1024) throw new ApiError(ErrorCodes.BAD_REQUEST, 413, "Telegram update is too large.");
  const payload = parseTelegramUpdate(raw), hash = createHash("sha256").update(serialized).digest("hex");
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`telegram-receipt:${connection.id}:${payload.updateId}`}, 0))`;
    const current = await tx.telegramBotConnection.findFirst({ where: { id: connection.id, tenantId: connection.tenantId, webhookEpoch: connection.webhookEpoch, status: "ACTIVE", webhookSecretDigest: expected }, select: { id: true } });
    if (!current) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The Telegram webhook changed.");
    const prior = await tx.telegramUpdateReceipt.findUnique({ where: { connectionId_updateId: { connectionId: connection.id, updateId: payload.updateId } }, select: { payloadHash: true } });
    if (prior) { if (prior.payloadHash !== hash) throw new ApiError(ErrorCodes.CONFLICT, 409, "This Telegram update identity has different content."); return; }
    await tx.telegramUpdateReceipt.create({ data: { tenantId: connection.tenantId, connectionId: connection.id, updateId: payload.updateId, payloadHash: hash, webhookEpoch: connection.webhookEpoch, payload: payload as unknown as Prisma.InputJsonValue } });
  });
  return { accepted: true };
}
export async function processTelegramReceipt(id: string) {
  const claimToken = randomUUID(), now = new Date();
  const claimed = await prisma.telegramUpdateReceipt.updateMany({ where: { id, OR: [{ status: "PENDING" }, { status: "PROCESSING", claimedAt: { lt: new Date(+now - 5 * 60000) } }], AND: [{ OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }] }, data: { status: "PROCESSING", claimToken, claimedAt: now, attempts: { increment: 1 } } });
  if (!claimed.count) return;
  const row = await prisma.telegramUpdateReceipt.findFirst({ where: { id, claimToken, status: "PROCESSING" }, include: { connection: true } });
  if (!row) return;
  const where = { id, tenantId: row.tenantId, status: "PROCESSING" as const, claimToken };
  try {
    const active = await prisma.tenant.findFirst({ where: { id: row.tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
    if (!active || row.connection.status !== "ACTIVE" || row.connection.webhookEpoch !== row.webhookEpoch || !await isChannelAvailable("TELEGRAM", row.tenantId)) {
      await prisma.telegramUpdateReceipt.updateMany({ where, data: { status: "IGNORED", failureReason: "The bot or channel is unavailable.", processedAt: new Date() } }); return;
    }
    const payload = row.payload as unknown as TelegramInboundPayload;
    if (!payload.chatId || !payload.chatType) { await prisma.telegramUpdateReceipt.updateMany({ where, data: { status: "IGNORED", processedAt: new Date() } }); return; }
    if (payload.kind === "member" && payload.memberBotId === row.connection.botId) {
      await prisma.telegramChatDestination.updateMany({ where: { tenantId: row.tenantId, connectionId: row.connectionId, chatId: payload.chatId }, data: { status: payload.blocked ? "BLOCKED" : "OBSERVED", revision: { increment: 1 }, lastObservedAt: new Date() } });
    } else if (payload.kind === "message" && payload.messageId && payload.text && payload.date) {
      const existing = await prisma.telegramChatDestination.findUnique({ where: { connectionId_chatId: { connectionId: row.connectionId, chatId: payload.chatId } }, select: { status: true } });
      const consent = payload.chatType === "PRIVATE" ? /^(stop|unsubscribe)$/i.test(payload.text.trim()) ? "STOP" as const : /^\/start$/i.test(payload.text.trim()) ? "START" as const : undefined : undefined;
      const authorized = payload.chatType === "PRIVATE" && (consent === "START" || !existing || existing.status === "AUTHORIZED") && consent !== "STOP";
      const destination = await prisma.telegramChatDestination.upsert({ where: { connectionId_chatId: { connectionId: row.connectionId, chatId: payload.chatId } }, update: { title: payload.title, username: payload.username, lastObservedAt: new Date(), ...(consent === "START" ? { status: "AUTHORIZED", authorizedAt: new Date(), revision: { increment: 1 } } : {}) }, create: { tenantId: row.tenantId, connectionId: row.connectionId, chatId: payload.chatId, type: payload.chatType, title: payload.title, username: payload.username, status: consent === "STOP" ? "REVOKED" : authorized ? "AUTHORIZED" : "OBSERVED", authorizedAt: authorized ? new Date() : null, lastObservedAt: new Date() } });
      if (payload.chatType === "PRIVATE") {
        const result = await ingestInboundChannelMessage({ tenantId: row.tenantId, channel: "TELEGRAM", externalId: payload.chatId, receivingAccountId: row.connectionId, receivingAccountEpoch: row.webhookEpoch, providerMessageId: `${payload.chatId}:${payload.messageId}`, displayName: payload.title, text: payload.text, inboundAt: new Date(payload.date * 1000), nativeReplyEligible: authorized && destination.status === "AUTHORIZED", telegramConsent: consent });
        await prisma.telegramChatDestination.updateMany({ where: { id: destination.id, tenantId: row.tenantId, connectionId: row.connectionId }, data: { conversationId: result.conversationId } });
      }
      await prisma.telegramBotConnection.updateMany({ where: { id: row.connectionId, tenantId: row.tenantId, webhookEpoch: row.webhookEpoch }, data: { lastInboundAt: new Date() } });
    }
    await prisma.telegramUpdateReceipt.updateMany({ where, data: { status: payload.kind === "ignored" ? "IGNORED" : "PROCESSED", processedAt: new Date(), failureReason: null } });
  } catch {
    await prisma.telegramUpdateReceipt.updateMany({ where, data: { status: row.attempts < 3 ? "PENDING" : "FAILED", nextAttemptAt: new Date(Date.now() + 30_000), failureReason: "Telegram ingestion could not finish. No provider send was retried." } });
  }
}
