import { prisma, type Prisma, type SocialAccount } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { platformRoleCanAccessRequest } from "../middleware/rbac";
import { assertSocialCommentActor, type SocialCommentActor } from "./socialCommentActor.service";
import { YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";
import { refreshYouTubeLiveChatCredentials, youtubeOAuthEnabled } from "./socialYouTubeOAuth.service";
import { inspectYouTubeLiveVideo } from "./youtubeLiveChatTransport";
import { parseYouTubeLiveRules, socialCommentAccountFingerprint, youtubeLiveChatEnabled, youtubeLiveSettingsSchema } from "./youtubeLiveChatCore";
import { logAudit, type AuditInput } from "./audit.service";
import type { z } from "zod";

type Input = z.infer<typeof youtubeLiveSettingsSchema>;
type Meta = Pick<AuditInput, "ipAddress" | "userAgent">;
export function hasYouTubeLiveGrant(account: SocialAccount) {
  return account.platform === "YOUTUBE" && account.status === "CONNECTED" && Boolean(account.externalId && account.oauthRefreshToken && account.oauthAuthorizedUserId && account.oauthGrantedAt && account.oauthGrantedScopes.includes(YOUTUBE_COMMENT_SCOPE));
}
export async function youtubeLiveAccount(tenantId: string, accountId: string, db: Pick<Prisma.TransactionClient, "socialAccount"> = prisma) {
  const account = await db.socialAccount.findFirst({ where: { id: accountId, tenantId, platform: "YOUTUBE" } });
  if (!account?.externalId) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Saved YouTube channel not found. Connect it in Social Publishing first.");
  return account;
}
export function assertYouTubeLiveEnabled() {
  if (!youtubeLiveChatEnabled()) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "YouTube live chat replies are not enabled on this installation.");
}
export async function lockYouTubeLiveSettings(tx: Prisma.TransactionClient, tenantId: string, settingsId: string) {
  await tx.$queryRaw`SELECT "id" FROM "YouTubeLiveChatSettings" WHERE "tenantId" = ${tenantId} AND "id" = ${settingsId} FOR UPDATE`;
}
export async function youtubeLiveOverview(actor: SocialCommentActor) {
  await assertSocialCommentActor(actor, prisma, true, false);
  const accounts = await prisma.socialAccount.findMany({ where: { tenantId: actor.tenantId, platform: "YOUTUBE" }, orderBy: { createdAt: "asc" }, take: 50 });
  const ids = accounts.map(account => account.id);
  const [settings, receipts, oauthReady] = await Promise.all([
    prisma.youTubeLiveChatSettings.findMany({ where: { tenantId: actor.tenantId, accountId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.youTubeLiveChatReceipt.findMany({ where: { tenantId: actor.tenantId, accountId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 100,
      select: { id: true, settingsId: true, accountId: true, videoId: true, messageText: true, replyText: true, status: true, reason: true, providerReplyId: true, createdAt: true } }),
    youtubeOAuthEnabled(),
  ]);
  const caller = await assertSocialCommentActor(actor, prisma, true, false);
  const canManage = caller.role !== "SUPER_ADMIN" || platformRoleCanAccessRequest(caller.platformRole, "PUT", "/api/v1/youtube/live-chat/accounts/_/settings");
  return { featureEnabled: youtubeLiveChatEnabled(), oauthReady, canManage, accounts: accounts.map(account => ({
    id: account.id, channelId: account.externalId, handle: account.handle, status: account.status,
    canAuthorize: canManage && youtubeLiveChatEnabled() && oauthReady && account.status === "CONNECTED",
    available: canManage && youtubeLiveChatEnabled() && oauthReady && hasYouTubeLiveGrant(account),
    reason: !canManage ? "ROLE_READ_ONLY" : !youtubeLiveChatEnabled() ? "INSTALLATION_DISABLED" : !oauthReady ? "OAUTH_NOT_CONFIGURED" : !hasYouTubeLiveGrant(account) ? "AUTHORIZATION_REQUIRED" : null,
  })), settings: settings.map(row => ({ id: row.id, accountId: row.accountId, videoId: row.videoId, liveChatId: row.liveChatId, enabled: row.enabled,
    policyRevision: row.policyRevision, rules: parseYouTubeLiveRules(row.rules), dailyCap: row.dailyCap, lastPollAt: row.lastPollAt, lastSuccessAt: row.lastSuccessAt,
    nextPollAt: row.nextPollAt, endedAt: row.endedAt, errorCode: row.errorCode })), receipts };
}
export async function saveYouTubeLiveSettings(actor: SocialCommentActor, accountId: string, input: Input, meta?: Meta) {
  await assertSocialCommentActor(actor, prisma, input.enabled);
  const account = await youtubeLiveAccount(actor.tenantId, accountId);
  let binding: { liveChatId: string } | null = null;
  if (input.enabled) {
    assertYouTubeLiveEnabled();
    if (!input.consent || !hasYouTubeLiveGrant(account) || !input.rules.some(rule => rule.enabled)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Authorize this channel, approve at least one enabled keyword rule and explicitly consent before starting live replies.");
    await assertSocialCommentActor({ tenantId: actor.tenantId, userId: account.oauthAuthorizedUserId! });
    const credentials = await refreshYouTubeLiveChatCredentials({ channelId: account.externalId!, encryptedRefreshToken: account.oauthRefreshToken!, grantedScopes: account.oauthGrantedScopes });
    binding = await inspectYouTubeLiveVideo(credentials.token, input.videoId, account.externalId!);
  }
  return prisma.$transaction(async tx => {
    await assertSocialCommentActor(actor, tx, input.enabled);
    const current = await youtubeLiveAccount(actor.tenantId, accountId, tx);
    if (socialCommentAccountFingerprint(current) !== socialCommentAccountFingerprint(account)) throw new ApiError(ErrorCodes.CONFLICT, 409, "The YouTube connection changed. Reload before saving.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`youtube-live:${actor.tenantId}:${accountId}:${input.videoId}`}, 0))`;
    const initialized = await tx.youTubeLiveChatSettings.upsert({ where: { tenantId_accountId_videoId: { tenantId: actor.tenantId, accountId, videoId: input.videoId } },
      create: { tenantId: actor.tenantId, accountId, videoId: input.videoId, channelId: current.externalId! }, update: {} });
    await lockYouTubeLiveSettings(tx, actor.tenantId, initialized.id);
    const row = await tx.youTubeLiveChatSettings.findFirst({ where: { id: initialized.id, tenantId: actor.tenantId } });
    if (!row || row.policyRevision !== input.expectedRevision) throw new ApiError(ErrorCodes.CONFLICT, 409, "Live reply settings changed. Reload before saving.");
    if (input.enabled) {
      assertYouTubeLiveEnabled();
      await assertSocialCommentActor({ tenantId: actor.tenantId, userId: current.oauthAuthorizedUserId! }, tx);
    }
    const changed = await tx.youTubeLiveChatSettings.updateMany({ where: { id: row.id, tenantId: actor.tenantId, policyRevision: input.expectedRevision }, data: {
      enabled: input.enabled, enabledAt: input.enabled ? new Date() : null, consentAt: input.enabled ? new Date() : row.consentAt,
      enabledByUserId: input.enabled ? actor.userId : row.enabledByUserId, accountFingerprint: input.enabled ? socialCommentAccountFingerprint(current) : row.accountFingerprint,
      channelId: current.externalId!, liveChatId: binding?.liveChatId ?? row.liveChatId, rules: input.rules as Prisma.InputJsonValue,
      dailyCap: input.dailyCap, policyRevision: { increment: 1 }, nextPollAt: input.enabled ? new Date() : null,
      pollPageToken: null, pollLeaseToken: null, pollLeaseUntil: null, endedAt: null, errorCode: null,
    } });
    if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Live reply settings changed. Reload before saving.");
    await tx.youTubeLiveChatReceipt.updateMany({ where: { tenantId: actor.tenantId, settingsId: row.id, status: "READY" }, data: { status: "HANDOFF", reason: "POLICY_CHANGED" } });
    await logAudit({ tenantId: actor.tenantId, userId: actor.userId, action: "UPDATE", resource: "YouTubeLiveChat", resourceId: row.id, newValues: { operation: "SAVE_SETTINGS", enabled: input.enabled, ruleCount: input.rules.length }, ...meta }, tx);
    return { id: row.id };
  });
}
export async function handoffYouTubeLiveReceipt(actor: SocialCommentActor, receiptId: string, meta?: Meta) {
  await assertSocialCommentActor(actor, prisma, false);
  return prisma.$transaction(async tx => {
    await assertSocialCommentActor(actor, tx, false);
    const changed = await tx.youTubeLiveChatReceipt.updateMany({ where: { id: receiptId, tenantId: actor.tenantId, status: { in: ["READY", "FAILED", "SKIPPED", "UNKNOWN"] } }, data: { status: "HANDOFF", reason: "HANDLED_WITHOUT_RESEND" } });
    if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "This live reply is dispatching, already sent or unavailable.");
    await logAudit({ tenantId: actor.tenantId, userId: actor.userId, action: "UPDATE", resource: "YouTubeLiveChat", resourceId: receiptId, newValues: { operation: "HANDOFF_WITHOUT_RESEND" }, ...meta }, tx);
    return { handled: true };
  });
}
