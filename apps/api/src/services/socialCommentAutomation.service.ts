import { prisma, type Prisma, type SocialAccount } from "@nexaflow/db";
import { platformRoleCanAccessRequest } from "../middleware/rbac";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { z } from "zod";
import { assertSocialCommentActor, type SocialCommentActor } from "./socialCommentActor.service";
import { socialCommentAccountFingerprint, socialCommentRuleSchema, socialCommentSettingsSchema, socialCommentsEnabled, YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";
import { refreshYouTubeCommentCredentials, youtubeOAuthEnabled } from "./socialYouTubeOAuth.service";
import { verifyYouTubeVideoOwners } from "./socialYouTubeComments";
import { logAudit, type AuditInput } from "./audit.service";

type SettingsInput = z.infer<typeof socialCommentSettingsSchema>;
type RuleInput = z.infer<typeof socialCommentRuleSchema>;
type AuditMeta = Pick<AuditInput, "ipAddress" | "userAgent">;
const audit = (tx: Prisma.TransactionClient, actor: SocialCommentActor, action: "CREATE" | "UPDATE" | "DELETE", resourceId: string, operation: string, meta?: AuditMeta) =>
  logAudit({ tenantId: actor.tenantId, userId: actor.userId, action, resource: "SocialCommentAutomation", resourceId, newValues: { operation }, ...meta }, tx);
const unavailable = () => new ApiError(ErrorCodes.FORBIDDEN, 403, "YouTube comment replies are not enabled on this installation.");
export function assertSocialCommentsEnabled() { if (!socialCommentsEnabled()) throw unavailable(); }
export function accountHasCommentGrant(account: SocialAccount) {
  return account.platform === "YOUTUBE" && account.status === "CONNECTED" && Boolean(account.externalId && account.oauthRefreshToken &&
    account.oauthAuthorizedUserId && account.oauthGrantedAt && account.oauthGrantedScopes.includes(YOUTUBE_COMMENT_SCOPE));
}
export async function commentAccount(tenantId: string, accountId: string, db: Pick<Prisma.TransactionClient, "socialAccount"> = prisma) {
  const account = await db.socialAccount.findFirst({ where: { tenantId, id: accountId, platform: { in: ["YOUTUBE", "LINKEDIN"] } } });
  if (!account) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Social account not found.");
  return account;
}
function assertYouTube(account: SocialAccount) {
  if (account.platform !== "YOUTUBE") throw new ApiError(ErrorCodes.FORBIDDEN, 403, "LinkedIn comment automation requires approved feed read/write access; this connector does not provide it.");
}
export async function lockSocialCommentSettings(tx: Prisma.TransactionClient, tenantId: string, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "SocialCommentSettings" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
}
async function ensureSettings(tx: Prisma.TransactionClient, account: SocialAccount) {
  if (!account.externalId) throw new ApiError(ErrorCodes.CONFLICT, 409, "Reconnect and verify the channel.");
  // A row lock cannot serialize the first insert because no row exists yet.
  // Share this account-scoped lock with rule creation before the Prisma upsert.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`social-comment-settings:${account.tenantId}:${account.id}`}, 0))`;
  return tx.socialCommentSettings.upsert({ where: { tenantId_accountId: { tenantId: account.tenantId, accountId: account.id } },
    create: { tenantId: account.tenantId, accountId: account.id, channelId: account.externalId, policyRevision: 0 }, update: {} });
}
function safeSettings(settings: Awaited<ReturnType<typeof ensureSettings>>) {
  return { id: settings.id, enabled: settings.enabled, enabledAt: settings.enabledAt?.toISOString() ?? null, consentAt: settings.consentAt?.toISOString() ?? null,
    policyRevision: settings.policyRevision, allOwnVideos: settings.allOwnVideos, videoIds: settings.videoIds, dailyCap: settings.dailyCap,
    lastPollAt: settings.lastPollAt?.toISOString() ?? null, lastSuccessAt: settings.lastSuccessAt?.toISOString() ?? null, backlog: settings.backlog, errorCode: settings.errorCode };
}
export async function socialCommentOverview(actor: SocialCommentActor) {
  await assertSocialCommentActor(actor, prisma, true, false);
  const accounts = await prisma.socialAccount.findMany({ where: { tenantId: actor.tenantId, platform: { in: ["YOUTUBE", "LINKEDIN"] } }, orderBy: { createdAt: "asc" }, take: 50 });
  const ids = accounts.map(account => account.id);
  const [settings, rules, receipts, oauthEnabled] = await Promise.all([
    prisma.socialCommentSettings.findMany({ where: { tenantId: actor.tenantId, accountId: { in: ids } } }),
    prisma.socialCommentRule.findMany({ where: { tenantId: actor.tenantId, settings: { accountId: { in: ids } } }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }], take: 1000 }),
    prisma.socialCommentReceipt.findMany({ where: { tenantId: actor.tenantId, accountId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, accountId: true, videoId: true, commentText: true, replyText: true, status: true, reason: true, providerReplyId: true, publishedAt: true, createdAt: true } }),
    youtubeOAuthEnabled(),
  ]);
  const caller = await assertSocialCommentActor(actor, prisma, true, false);
  const canManage = Boolean(caller && (caller.role !== "SUPER_ADMIN" || platformRoleCanAccessRequest(caller.platformRole, "POST", "/api/v1/social/comment-automation/accounts/_/rules")));
  return { canManage, featureEnabled: socialCommentsEnabled(), accounts: accounts.map(account => {
    const saved = settings.find(row => row.accountId === account.id);
    const granted = accountHasCommentGrant(account);
    return { id: account.id, platform: account.platform, handle: account.handle, status: account.status, channelId: account.externalId,
      available: canManage && socialCommentsEnabled() && granted, canAuthorize: canManage && socialCommentsEnabled() && oauthEnabled && account.platform === "YOUTUBE" && account.status === "CONNECTED",
      reason: !canManage ? "PLATFORM_ROLE_READ_ONLY" : account.platform === "LINKEDIN" ? "LINKEDIN_FEED_ACCESS_UNAVAILABLE" : !socialCommentsEnabled() ? "INSTALLATION_DISABLED"
        : !oauthEnabled ? "OAUTH_NOT_CONFIGURED" : !granted ? "COMMENT_AUTHORIZATION_REQUIRED" : null,
      settings: saved ? safeSettings(saved) : null, rules: saved ? rules.filter(rule => rule.settingsId === saved.id).map(rule => ({
        id: rule.id, name: rule.name, enabled: rule.enabled, matchType: rule.matchType, keywords: rule.keywords, replyText: rule.replyText, priority: rule.priority, revision: rule.revision,
      })) : [] };
  }), receipts };
}

export async function saveSocialCommentSettings(actor: SocialCommentActor, accountId: string, input: SettingsInput, meta?: AuditMeta) {
  await assertSocialCommentActor(actor, prisma, input.enabled);
  if (input.enabled) assertSocialCommentsEnabled();
  const account = await commentAccount(actor.tenantId, accountId); assertYouTube(account);
  if (input.enabled && !input.allOwnVideos && !input.videoIds.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose specific owned videos or explicitly select all your channel videos.");
  if (input.enabled) {
    if (!input.consent || !accountHasCommentGrant(account)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Authorize comments and explicitly consent before enabling public replies.");
    await assertSocialCommentActor({ tenantId: actor.tenantId, userId: account.oauthAuthorizedUserId! });
    const credentials = await refreshYouTubeCommentCredentials({ channelId: account.externalId!, encryptedRefreshToken: account.oauthRefreshToken!, grantedScopes: account.oauthGrantedScopes });
    if (!input.allOwnVideos && (await verifyYouTubeVideoOwners(credentials.token, input.videoIds, account.externalId!)).size !== new Set(input.videoIds).size) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose only public or unlisted videos owned by this connected channel.");
    }
  }
  return prisma.$transaction(async tx => {
    await assertSocialCommentActor(actor, tx, input.enabled);
    const currentAccount = await commentAccount(actor.tenantId, accountId, tx);
    if (socialCommentAccountFingerprint(currentAccount) !== socialCommentAccountFingerprint(account)) throw new ApiError(ErrorCodes.CONFLICT, 409, "The connection changed. Reload before enabling replies.");
    const initialized = await ensureSettings(tx, currentAccount); await lockSocialCommentSettings(tx, actor.tenantId, initialized.id);
    // Compare only after the lock. Concurrent first saves can both have observed
    // no row before their upsert, but only one may consume revision zero.
    const row = await tx.socialCommentSettings.findUnique({ where: { tenantId_accountId: { tenantId: actor.tenantId, accountId } } });
    if (!row || row.id !== initialized.id || row.policyRevision !== input.expectedRevision) throw new ApiError(ErrorCodes.CONFLICT, 409, "Reply settings changed. Reload before saving.");
    if (input.enabled && !await tx.socialCommentRule.findFirst({ where: { tenantId: actor.tenantId, settingsId: row.id, enabled: true }, select: { id: true } })) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save at least one enabled keyword rule first.");
    }
    await assertSocialCommentActor(actor, tx, input.enabled);
    if (input.enabled) assertSocialCommentsEnabled();
    if (input.enabled) await assertSocialCommentActor({ tenantId: actor.tenantId, userId: currentAccount.oauthAuthorizedUserId! }, tx);
    const updated = await tx.socialCommentSettings.updateMany({ where: { id: row.id, tenantId: actor.tenantId, policyRevision: row.policyRevision }, data: {
      enabled: input.enabled, enabledAt: input.enabled ? new Date() : null, consentAt: input.enabled ? new Date() : row.consentAt,
      enabledByUserId: input.enabled ? actor.userId : row.enabledByUserId, accountFingerprint: input.enabled ? socialCommentAccountFingerprint(currentAccount) : row.accountFingerprint,
      policyRevision: { increment: 1 }, channelId: currentAccount.externalId!, allOwnVideos: input.allOwnVideos, videoIds: [...new Set(input.videoIds)], dailyCap: input.dailyCap,
      pollPageToken: null, scanBoundaryAt: null, scanHeadAt: null, nextPollAt: input.enabled ? new Date() : null, pollLeaseToken: null, pollLeaseUntil: null, backlog: false, errorCode: null,
    } });
    if (updated.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Reply settings changed. Reload before saving.");
    await tx.socialCommentReceipt.updateMany({ where: { tenantId: actor.tenantId, settingsId: row.id, status: "READY" }, data: { status: "HANDOFF", reason: "POLICY_CHANGED" } });
    await audit(tx, actor, "UPDATE", accountId, "SAVE_SETTINGS", meta);
    return { id: row.id };
  });
}

export async function saveSocialCommentRule(actor: SocialCommentActor, accountId: string, ruleId: string | null, input: RuleInput, meta?: AuditMeta) {
  assertSocialCommentsEnabled(); await assertSocialCommentActor(actor);
  return prisma.$transaction(async tx => {
    await assertSocialCommentActor(actor, tx);
    const account = await commentAccount(actor.tenantId, accountId, tx); assertYouTube(account);
    const settings = await ensureSettings(tx, account); await lockSocialCommentSettings(tx, actor.tenantId, settings.id);
    await assertSocialCommentActor(actor, tx);
    const data = { name: input.name, enabled: input.enabled, matchType: input.matchType, keywords: [...new Set(input.keywords)], replyText: input.replyText, priority: input.priority };
    if (!ruleId) {
      if (input.expectedRevision !== 0 || await tx.socialCommentRule.count({ where: { tenantId: actor.tenantId, settingsId: settings.id } }) >= 20) throw new ApiError(ErrorCodes.CONFLICT, 409, "Create at most 20 keyword rules for this channel.");
      const created = await tx.socialCommentRule.create({ data: { ...data, tenantId: actor.tenantId, settingsId: settings.id } });
      await audit(tx, actor, "CREATE", created.id, "CREATE_RULE", meta); return created;
    }
    const changed = await tx.socialCommentRule.updateMany({ where: { id: ruleId, tenantId: actor.tenantId, settingsId: settings.id, revision: input.expectedRevision }, data: { ...data, revision: { increment: 1 } } });
    if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "This rule changed or is unavailable. Reload before saving.");
    await tx.socialCommentReceipt.updateMany({ where: { tenantId: actor.tenantId, settingsId: settings.id, ruleId, status: "READY" }, data: { status: "HANDOFF", reason: "RULE_CHANGED" } });
    await audit(tx, actor, "UPDATE", ruleId, "UPDATE_RULE", meta);
    return { id: ruleId };
  });
}

export async function handoffSocialComment(actor: SocialCommentActor, receiptId: string, meta?: AuditMeta) {
  await assertSocialCommentActor(actor, prisma, false);
  await prisma.$transaction(async tx => {
  await assertSocialCommentActor(actor, tx, false);
  const changed = await tx.socialCommentReceipt.updateMany({ where: { id: receiptId, tenantId: actor.tenantId, status: { in: ["READY", "FAILED", "SKIPPED", "UNKNOWN"] } },
    data: { status: "HANDOFF", reason: "HANDLED_WITHOUT_RESEND", claimToken: null } });
  if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "This reply is already dispatching, sent or unavailable. Check the native thread.");
  await audit(tx, actor, "UPDATE", receiptId, "HANDOFF_WITHOUT_RESEND", meta);
  });
}

export async function deleteSocialCommentData(actor: SocialCommentActor, accountId: string, meta?: AuditMeta) {
  await assertSocialCommentActor(actor, prisma, false);
  await prisma.$transaction(async tx => {
    await assertSocialCommentActor(actor, tx, false);
    const settings = await tx.socialCommentSettings.findUnique({ where: { tenantId_accountId: { tenantId: actor.tenantId, accountId } } });
    if (!settings) { await audit(tx, actor, "DELETE", accountId, "DELETE_STORED_COMMENT_DATA", meta); return; }
    await lockSocialCommentSettings(tx, actor.tenantId, settings.id);
    await tx.socialCommentSettings.updateMany({ where: { tenantId: actor.tenantId, id: settings.id }, data: { enabled: false, enabledAt: null, policyRevision: { increment: 1 } } });
    await tx.socialCommentReceipt.deleteMany({ where: { tenantId: actor.tenantId, settingsId: settings.id } });
    await tx.socialCommentRule.deleteMany({ where: { tenantId: actor.tenantId, settingsId: settings.id } });
    await tx.socialCommentSettings.deleteMany({ where: { tenantId: actor.tenantId, id: settings.id } });
    await audit(tx, actor, "DELETE", accountId, "DELETE_STORED_COMMENT_DATA", meta);
  });
}
