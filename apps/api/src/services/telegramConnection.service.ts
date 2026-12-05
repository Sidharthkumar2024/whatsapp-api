import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import { telegramGetMe, telegramGetWebhookInfo, telegramSetWebhook, telegramDeleteWebhook } from "./telegramBotApi.service";
import { telegramActor, assertTelegramActorCurrent, type TelegramScope } from "./telegramAccess.service";
import { auditTelegram, type TelegramAuditMeta } from "./telegramAudit.service";
import { lockPlanConnectionTenant, assertPlanChannelEnabled } from "./planEntitlements.service";

export const telegramSecretDigest = (secret: string) => createHash("sha256").update(secret).digest("hex");
export const safeTelegramConnection = { id: true, botId: true, username: true, displayName: true, credentialRevision: true, status: true, revision: true, lastCheckedAt: true, lastInboundAt: true, lastError: true, createdAt: true, updatedAt: true } as const;
export function telegramWebhookUrl(routeKey: string) {
  const base = new URL(process.env.API_URL || "http://localhost:3001");
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Configure the public HTTPS API origin before installing the Telegram webhook.");
  return new URL(`/api/v1/public/telegram/${routeKey}/webhook`, base).href;
}
const error = (message: string, code = 409) => new ApiError(code === 404 ? ErrorCodes.NOT_FOUND : ErrorCodes.CONFLICT, code, message);
export async function listTelegramConnections(scope: TelegramScope) {
  const actor = await telegramActor(scope, "read", prisma, true);
  const connections = await prisma.telegramBotConnection.findMany({ where: { tenantId: scope.tenantId }, select: safeTelegramConnection, orderBy: { createdAt: "asc" }, take: 100 });
  await assertTelegramActorCurrent(scope, actor, "read", prisma, true);
  return { connections, canManage: actor.features.channelTelegram && actor.canManage, canReply: actor.features.channelTelegram && actor.canReply, canDisconnect: actor.canDisconnect, canCancel: actor.canCancel, capabilities: { text: true, media: false, groups: false, channels: false, scheduling: true } };
}
export async function connectTelegram(scope: TelegramScope, token: string, expectedRevision?: number, meta?: TelegramAuditMeta) {
  const actor = await telegramActor(scope, "manage");
  const verified = await telegramGetMe(token, () => assertTelegramActorCurrent(scope, actor, "manage").then(() => undefined));
  if (verified.status !== "accepted") throw error("Telegram could not verify this bot token. Check the token and try again.", 400);
  const identity = verified.value;
  return prisma.$transaction(async tx => {
    await lockPlanConnectionTenant(tx, scope.tenantId);
    await assertTelegramActorCurrent(scope, actor, "manage", tx);
    const policy = await assertPlanChannelEnabled(scope.tenantId, "TELEGRAM", tx);
    const prior = await tx.telegramBotConnection.findUnique({ where: { botId: identity.botId } });
    if (prior && prior.tenantId !== scope.tenantId) throw error("This bot is already bound to another workspace.");
    if (prior && expectedRevision !== prior.revision) throw error("This bot changed. Reload before replacing its credentials.");
    const count = await tx.telegramBotConnection.count({ where: { tenantId: scope.tenantId, status: { not: "DISCONNECTED" } } });
    const connectionLimit = policy && "connectionLimit" in policy && typeof policy.connectionLimit === "number" ? policy.connectionLimit : null;
    if ((!prior || prior.status === "DISCONNECTED") && connectionLimit != null && count >= connectionLimit) throw error("The Telegram connection allowance has been reached.");
    const secret = randomBytes(32).toString("base64url");
    const data = { username: identity.username, displayName: identity.name, encryptedToken: encryptToken(token), webhookSecretDigest: telegramSecretDigest(secret), encryptedWebhookSecret: encryptToken(secret), status: "SETUP_PENDING" as const, lastError: null };
    if (prior) {
      await tx.aiAgentChannelBinding.updateMany({ where: { tenantId: scope.tenantId, channel: "TELEGRAM", accountId: prior.id }, data: { enabled: false } });
      await tx.nativeFlowBinding.updateMany({ where: { tenantId: scope.tenantId, channel: "TELEGRAM", accountId: prior.id }, data: { enabled: false } });
      const value = await tx.telegramBotConnection.update({ where: { id: prior.id }, data: { ...data, credentialRevision: { increment: 1 }, webhookEpoch: { increment: 1 }, revision: { increment: 1 } }, select: safeTelegramConnection });
      await auditTelegram(tx, scope, "connect_rotate", prior.id, meta); return value;
    }
    const value = await tx.telegramBotConnection.create({ data: { ...data, tenantId: scope.tenantId, botId: identity.botId, routeKey: randomBytes(24).toString("base64url"), createdByUserId: scope.userId }, select: safeTelegramConnection });
    await auditTelegram(tx, scope, "connect", value.id, meta); return value;
  });
}
async function current(scope: TelegramScope, id: string) {
  const row = await prisma.telegramBotConnection.findFirst({ where: { id, tenantId: scope.tenantId } });
  if (!row) throw error("Telegram bot not found.", 404);
  return row;
}
export async function setupTelegramWebhook(scope: TelegramScope, id: string, revision: number, replaceExistingWebhook: boolean, meta?: TelegramAuditMeta) {
  const actor = await telegramActor(scope, "manage"), row = await current(scope, id);
  if (row.revision !== revision || row.status === "DISCONNECTED") throw error("This bot changed. Reload before setting up its webhook.");
  const url = telegramWebhookUrl(row.routeKey), credentials = { token: decryptToken(row.encryptedToken), botId: row.botId };
  let expected = row.revision;
  const guard = async () => { await assertTelegramActorCurrent(scope, actor, "manage"); const next = await current(scope, id); if (next.revision !== expected || next.credentialRevision !== row.credentialRevision || next.status === "DISCONNECTED") throw error("The bot connection changed."); };
  const existing = await telegramGetWebhookInfo(credentials, url, guard);
  if (existing.status !== "accepted") throw error("Telegram webhook status is unavailable. No replacement was attempted.");
  if (existing.value.configured && !existing.value.matchesExpectedUrl && !replaceExistingWebhook) throw error("This bot has an external webhook. Confirm replacement explicitly to continue.");
  await prisma.$transaction(async tx => {
    await assertTelegramActorCurrent(scope, actor, "manage", tx);
    const pending = await tx.telegramBotConnection.updateMany({ where: { id, tenantId: scope.tenantId, revision }, data: { status: "SETUP_PENDING", revision: { increment: 1 } } });
    if (!pending.count) throw error("The bot changed before setup.");
    await auditTelegram(tx, scope, "webhook_setup_pending", id, meta);
  });
  expected = revision + 1;
  const result = await telegramSetWebhook(credentials, { url, secretToken: decryptToken(row.encryptedWebhookSecret) }, guard);
  const changed = await prisma.$transaction(async tx => {
    await assertTelegramActorCurrent(scope, actor, "manage", tx);
    const changed = await tx.telegramBotConnection.updateMany({ where: { id, tenantId: scope.tenantId, revision: expected }, data: { status: result.status === "accepted" ? "ACTIVE" : "ERROR", lastCheckedAt: new Date(), lastError: result.status === "accepted" ? null : "Webhook setup was not confirmed. Recheck before retrying.", revision: { increment: 1 } } });
    if (changed.count) await auditTelegram(tx, scope, result.status === "accepted" ? "webhook_setup_confirmed" : "webhook_setup_unconfirmed", id, meta);
    return changed;
  });
  if (!changed.count) throw error("The bot connection changed while setup was running.");
  return prisma.telegramBotConnection.findFirst({ where: { id, tenantId: scope.tenantId }, select: safeTelegramConnection });
}
export async function checkTelegramConnection(scope: TelegramScope, id: string, meta?: TelegramAuditMeta) {
  const actor = await telegramActor(scope, "manage"), row = await current(scope, id);
  if (row.status === "DISCONNECTED") throw error("Reconnect this bot before checking its webhook.");
  const credentials = { token: decryptToken(row.encryptedToken), botId: row.botId };
  const guard = async () => { await assertTelegramActorCurrent(scope, actor, "manage"); if ((await current(scope, id)).revision !== row.revision) throw error("The bot changed."); };
  const me = await telegramGetMe(credentials.token, guard);
  const info = me.status === "accepted" && me.value.botId === row.botId ? await telegramGetWebhookInfo(credentials, telegramWebhookUrl(row.routeKey), guard) : null;
  const healthy = info?.status === "accepted" && info.value.matchesExpectedUrl === true;
  await guard();
  const changed = await prisma.$transaction(async tx => {
    await assertTelegramActorCurrent(scope, actor, "manage", tx);
    const changed = await tx.telegramBotConnection.updateMany({ where: { id, tenantId: scope.tenantId, revision: row.revision }, data: { status: healthy ? "ACTIVE" : "ERROR", lastCheckedAt: new Date(), lastError: healthy ? null : "Bot identity or this workspace's webhook could not be confirmed.", revision: { increment: 1 } } });
    if (changed.count) await auditTelegram(tx, scope, "health_check", id, meta); return changed;
  });
  if (!changed.count) throw error("The bot changed. Reload its status.");
  return prisma.telegramBotConnection.findFirst({ where: { id, tenantId: scope.tenantId }, select: safeTelegramConnection });
}
export async function disconnectTelegram(scope: TelegramScope, id: string, revision: number, meta?: TelegramAuditMeta) {
  const actor = await telegramActor(scope, "manage", prisma, true), row = await current(scope, id);
  if (row.status === "DISCONNECTED") return { disconnected: true, remoteWebhook: "unconfirmed" as const };
  if (row.revision !== revision) throw error("This bot changed. Reload before disconnecting.");
  await assertTelegramActorCurrent(scope, actor, "manage", prisma, true);
  await prisma.$transaction(async tx => {
    await assertTelegramActorCurrent(scope, actor, "manage", tx, true);
    const changed = await tx.telegramBotConnection.updateMany({ where: { id, tenantId: scope.tenantId, revision }, data: { status: "DISCONNECTED", encryptedToken: "", encryptedWebhookSecret: "", webhookSecretDigest: telegramSecretDigest(randomBytes(32).toString("base64url")), revision: { increment: 1 }, webhookEpoch: { increment: 1 } } });
    if (!changed.count) throw error("This bot changed.");
    await tx.aiAgentChannelBinding.updateMany({ where: { tenantId: scope.tenantId, channel: "TELEGRAM", accountId: id }, data: { enabled: false } });
    await tx.nativeFlowBinding.updateMany({ where: { tenantId: scope.tenantId, channel: "TELEGRAM", accountId: id }, data: { enabled: false } });
    await auditTelegram(tx, scope, "disconnect", id, meta);
    await tx.telegramOutbound.updateMany({ where: { tenantId: scope.tenantId, connectionId: id, status: { in: ["DRAFT", "SCHEDULED"] } }, data: { status: "CANCELLED", failureReason: "The bot was disconnected.", revision: { increment: 1 } } });
  });
  if (!actor.features.channelTelegram || !actor.features.integrations) return { disconnected: true, remoteWebhook: "unconfirmed" as const };
  // Local disconnection is authoritative even if remote cleanup is uncertain.
  const credentials = { token: decryptToken(row.encryptedToken), botId: row.botId };
  const guard = async () => { await assertTelegramActorCurrent(scope, actor, "manage"); const next = await current(scope, id); if (next.status !== "DISCONNECTED" || next.credentialRevision !== row.credentialRevision || next.revision !== revision + 1) throw error("The bot changed."); };
  const remote = await telegramGetWebhookInfo(credentials, telegramWebhookUrl(row.routeKey), guard).catch(() => null);
  const cleanup = remote?.status === "accepted" && remote.value.matchesExpectedUrl ? await telegramDeleteWebhook(credentials, guard) : null;
  return { disconnected: true, remoteWebhook: cleanup?.status === "accepted" ? "removed" as const : "unconfirmed" as const };
}
