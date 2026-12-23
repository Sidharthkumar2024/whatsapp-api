import { randomUUID } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { assertSocialCommentActor } from "./socialCommentActor.service";
import { accountHasCommentGrant, lockSocialCommentSettings } from "./socialCommentAutomation.service";
import { commentEligible, commentHash, COMMENT_ELIGIBILITY_MS, COMMENT_RETENTION_MS, matchesSocialComment, socialCommentAccountFingerprint, socialCommentsEnabled, stopComment } from "./socialCommentCore";
import { refreshYouTubeCommentCredentials } from "./socialYouTubeOAuth.service";
import { inspectYouTubeComment, listYouTubeCommentThreads, sendYouTubeCommentReply, verifyYouTubeVideoOwners, YouTubeCommentError, type YouTubePublicComment } from "./socialYouTubeComments";

async function context(tenantId: string, settingsId: string, db: Prisma.TransactionClient = prisma) {
  if (!socialCommentsEnabled()) return null;
  const settings = await db.socialCommentSettings.findFirst({ where: { tenantId, id: settingsId, enabled: true } });
  if (!settings?.enabledByUserId || !settings.enabledAt || !settings.consentAt) return null;
  const account = await db.socialAccount.findFirst({ where: { tenantId, id: settings.accountId, platform: "YOUTUBE", status: "CONNECTED" } });
  if (!account || !accountHasCommentGrant(account) || account.externalId !== settings.channelId ||
    socialCommentAccountFingerprint(account) !== settings.accountFingerprint) return null;
  try {
    await assertSocialCommentActor({ tenantId, userId: settings.enabledByUserId }, db);
    await assertSocialCommentActor({ tenantId, userId: account.oauthAuthorizedUserId! }, db);
  } catch { return null; }
  const rules = await db.socialCommentRule.findMany({ where: { tenantId, settingsId, enabled: true }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }], take: 20 });
  return { settings, account, rules };
}
type Context = NonNullable<Awaited<ReturnType<typeof context>>>;
async function pauseUnavailable(tenantId: string, settingsId: string) {
  await prisma.$transaction(async tx => {
    await tx.socialCommentSettings.updateMany({ where: { tenantId, id: settingsId, enabled: true }, data: { enabled: false, errorCode: "ACCESS_CHANGED", policyRevision: { increment: 1 } } });
    await tx.socialCommentReceipt.updateMany({ where: { tenantId, settingsId, status: "READY" }, data: { status: "HANDOFF", reason: "ACCESS_CHANGED" } });
    await tx.socialCommentReceipt.updateMany({ where: { tenantId, settingsId, expiresAt: { gt: new Date(Date.now() + COMMENT_ELIGIBILITY_MS) } }, data: { expiresAt: new Date(Date.now() + COMMENT_ELIGIBILITY_MS) } });
  });
}
async function credentials(ctx: Context) {
  return refreshYouTubeCommentCredentials({ channelId: ctx.settings.channelId, encryptedRefreshToken: ctx.account.oauthRefreshToken!, grantedScopes: ctx.account.oauthGrantedScopes });
}

async function persistPage(ctx: Context, lease: string, comments: YouTubePublicComment[], owned: Set<string>, cursor: {
  pageToken: string | null; boundary: Date; head: Date; complete: boolean;
}) {
  return prisma.$transaction(async tx => {
    await lockSocialCommentSettings(tx, ctx.settings.tenantId, ctx.settings.id);
    const fresh = await context(ctx.settings.tenantId, ctx.settings.id, tx);
    if (!fresh || fresh.settings.policyRevision !== ctx.settings.policyRevision || fresh.settings.pollLeaseToken !== lease) return false;
    const now = new Date();
    const pending = await tx.socialCommentReceipt.count({ where: { tenantId: ctx.settings.tenantId, settingsId: ctx.settings.id, status: "READY" } });
    const rows = comments.filter(event => commentEligible(event.publishedAt, fresh.settings.enabledAt, now)).map((event, index) => {
      const rule = fresh.rules.find(rule => matchesSocialComment(rule, event.text));
      const selected = fresh.settings.allOwnVideos || fresh.settings.videoIds.includes(event.videoId);
      const reason = !owned.has(event.videoId) ? "FOREIGN_OR_PRIVATE_VIDEO" : !selected ? "VIDEO_NOT_SELECTED"
        : !event.authorChannelId || event.authorChannelId === fresh.settings.channelId ? "SELF_OR_UNKNOWN_AUTHOR" : !event.canReply ? "REPLIES_DISABLED"
          : stopComment(event.text) ? "STOP_REQUEST" : !rule ? "NO_KEYWORD_MATCH" : pending + index >= 1000 ? "QUEUE_CAPACITY" : null;
      return { tenantId: fresh.settings.tenantId, settingsId: fresh.settings.id, accountId: fresh.settings.accountId, channelId: fresh.settings.channelId,
        videoId: event.videoId, threadId: event.threadId, commentId: event.commentId, publishedAt: event.publishedAt, commentText: event.text,
        commentHash: commentHash(event.text), authorChannelId: event.authorChannelId, settingsRevision: fresh.settings.policyRevision,
        ruleId: rule?.id ?? null, ruleRevision: rule?.revision ?? null, replyText: rule?.replyText ?? null,
        status: reason ? reason === "STOP_REQUEST" || reason === "QUEUE_CAPACITY" ? "HANDOFF" as const : "SKIPPED" as const : "READY" as const,
        reason, lastVerifiedAt: now, expiresAt: new Date(now.getTime() + COMMENT_RETENTION_MS) };
    });
    if (rows.length) await tx.socialCommentReceipt.createMany({ data: rows, skipDuplicates: true });
    const saved = await tx.socialCommentSettings.updateMany({ where: { tenantId: fresh.settings.tenantId, id: fresh.settings.id,
      policyRevision: fresh.settings.policyRevision, enabled: true, pollLeaseToken: lease }, data: {
      pollPageToken: cursor.complete ? null : cursor.pageToken, scanBoundaryAt: cursor.complete ? null : cursor.boundary,
      scanHeadAt: cursor.head, backlog: !cursor.complete, ...(cursor.complete && { lastSuccessAt: now }), errorCode: null,
    } });
    return saved.count === 1;
  });
}

export async function pollSocialComments(tenantId: string, settingsId: string) {
  if (!socialCommentsEnabled()) return;
  const ctx = await context(tenantId, settingsId); if (!ctx) return pauseUnavailable(tenantId, settingsId);
  const now = new Date(), lease = randomUUID();
  const claim = await prisma.socialCommentSettings.updateMany({ where: { tenantId, id: settingsId, enabled: true, policyRevision: ctx.settings.policyRevision,
    OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lt: now } }] },
    data: { pollLeaseToken: lease, pollLeaseUntil: new Date(now.getTime() + 120_000), lastPollAt: now } });
  if (claim.count !== 1) return;
  const boundary = ctx.settings.scanBoundaryAt ?? new Date(Math.max(ctx.settings.enabledAt!.getTime(), now.getTime() - COMMENT_ELIGIBILITY_MS,
    (ctx.settings.scanHeadAt?.getTime() ?? ctx.settings.enabledAt!.getTime()) - 10 * 60_000));
  let head = ctx.settings.scanHeadAt ?? ctx.settings.enabledAt!;
  let pageToken = ctx.settings.pollPageToken;
  let complete = false;
  try {
    const auth = await credentials(ctx);
    for (let page = 0; page < 2; page++) {
      if (!socialCommentsEnabled()) return;
      const found = await listYouTubeCommentThreads(auth.token, ctx.settings.channelId, pageToken);
      const owned = await verifyYouTubeVideoOwners(auth.token, found.items.map(item => item.videoId), ctx.settings.channelId);
      for (const event of found.items) if (event.publishedAt > head) head = event.publishedAt;
      complete = !found.nextPageToken || found.items.some(item => item.publishedAt <= boundary);
      pageToken = found.nextPageToken;
      if (!await persistPage(ctx, lease, found.items, owned, { pageToken, boundary, head, complete })) return;
      if (complete) break;
    }
    await prisma.socialCommentSettings.updateMany({ where: { tenantId, id: settingsId, pollLeaseToken: lease },
      data: { nextPollAt: new Date(Date.now() + (complete ? 5 * 60_000 : 10_000)) } });
  } catch (error) {
    const code = error instanceof YouTubeCommentError ? error.code : "ACCESS";
    await prisma.socialCommentSettings.updateMany({ where: { tenantId, id: settingsId, pollLeaseToken: lease }, data: {
      errorCode: code === "QUOTA" ? "QUOTA_PAUSED" : code === "ACCESS" ? "AUTHORIZATION_REQUIRED" : "POLL_RETRY",
      nextPollAt: new Date(Date.now() + (code === "QUOTA" ? 60 : 5) * 60_000),
      ...(code === "ACCESS" && { enabled: false, policyRevision: { increment: 1 } }),
      ...(["UNAVAILABLE", "INVALID"].includes(code) && { pollPageToken: null, backlog: true }),
    } });
    if (code === "ACCESS") await pauseUnavailable(tenantId, settingsId);
  } finally {
    await prisma.socialCommentSettings.updateMany({ where: { tenantId, id: settingsId, pollLeaseToken: lease }, data: { pollLeaseToken: null, pollLeaseUntil: null } });
  }
}

export async function dispatchSocialComment(tenantId: string, receiptId: string) {
  if (!socialCommentsEnabled()) return;
  const original = await prisma.socialCommentReceipt.findFirst({ where: { tenantId, id: receiptId, status: "READY", nextAttemptAt: { lte: new Date() } } });
  if (!original) return;
  const claimToken = randomUUID();
  const claimed = await prisma.$transaction(async tx => {
    await lockSocialCommentSettings(tx, tenantId, original.settingsId);
    const ctx = await context(tenantId, original.settingsId, tx);
    const rule = ctx?.rules.find(rule => rule.id === original.ruleId && rule.revision === original.ruleRevision);
    if (!ctx || !rule || ctx.settings.policyRevision !== original.settingsRevision || !commentEligible(original.publishedAt, ctx.settings.enabledAt)) {
      await tx.socialCommentReceipt.updateMany({ where: { tenantId, id: receiptId, status: "READY" }, data: { status: "HANDOFF", reason: "ACCESS_OR_POLICY_CHANGED" } }); return null;
    }
    if (ctx.settings.errorCode === "QUOTA_PAUSED" && ctx.settings.nextPollAt && ctx.settings.nextPollAt > new Date()) {
      await tx.socialCommentReceipt.updateMany({ where: { tenantId, id: receiptId, status: "READY" }, data: { reason: "QUOTA_PAUSED", nextAttemptAt: ctx.settings.nextPollAt } }); return null;
    }
    const used = await tx.socialCommentReceipt.count({ where: { tenantId, settingsId: original.settingsId, claimedAt: { gte: new Date(Date.now() - 86_400_000) }, status: { not: "READY" } } });
    if (used >= ctx.settings.dailyCap) {
      await tx.socialCommentReceipt.updateMany({ where: { tenantId, id: receiptId, status: "READY" }, data: { reason: "DAILY_CAP", nextAttemptAt: new Date(Date.now() + 60 * 60_000) } }); return null;
    }
    const count = await tx.socialCommentReceipt.updateMany({ where: { tenantId, id: receiptId, status: "READY", nextAttemptAt: { lte: new Date() } }, data: { status: "SENDING", claimToken, claimedAt: new Date(), reason: null } });
    return count.count === 1 ? ctx : null;
  });
  if (!claimed) return;
  let posted = false;
  const finish = (data: Prisma.SocialCommentReceiptUpdateManyMutationInput) => prisma.socialCommentReceipt.updateMany({ where: { tenantId, id: receiptId, status: "SENDING", claimToken }, data });
  try {
    const auth = await credentials(claimed);
    const text = await inspectYouTubeComment(auth.token, original, claimed.settings.channelId);
    if (text === null || commentHash(text) !== original.commentHash || stopComment(text)) {
      await finish({ status: "HANDOFF", reason: "COMMENT_CHANGED_OR_HANDLED", claimToken: null }); return;
    }
    const beforeRequest = async () => { const permitted = await prisma.$transaction(async tx => {
      await lockSocialCommentSettings(tx, tenantId, original.settingsId);
      const fresh = await context(tenantId, original.settingsId, tx);
      const rule = fresh?.rules.find(row => row.id === original.ruleId && row.revision === original.ruleRevision);
      const receipt = await tx.socialCommentReceipt.findFirst({ where: { tenantId, id: receiptId, status: "SENDING", claimToken } });
      return Boolean(fresh && rule && receipt && original.settingsRevision === fresh.settings.policyRevision &&
        matchesSocialComment(rule, text) && rule.replyText === original.replyText && commentEligible(original.publishedAt, fresh.settings.enabledAt));
    });
    if (!permitted || !socialCommentsEnabled()) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Reply access changed.");
    posted = true; };
    const result = await sendYouTubeCommentReply(auth.token, original.commentId, original.replyText!, claimed.settings.channelId, beforeRequest);
    await finish({ status: result.status, reason: "reason" in result ? result.reason : null,
      ...(result.status === "SENT" && { providerReplyId: result.providerReplyId, sentAt: new Date(), lastVerifiedAt: new Date(), expiresAt: new Date(Date.now() + COMMENT_RETENTION_MS) }), claimToken: null });
    if ("reason" in result && result.reason === "PERMISSION_REJECTED") await pauseUnavailable(tenantId, original.settingsId);
  } catch (error) {
    const denied = error instanceof ApiError || error instanceof YouTubeCommentError && error.code === "ACCESS";
    const quota = error instanceof YouTubeCommentError && error.code === "QUOTA";
    if (!posted && denied) { await finish({ status: "HANDOFF", reason: "AUTHORIZATION_REQUIRED", claimToken: null }).catch(() => undefined); await pauseUnavailable(tenantId, original.settingsId); }
    else await finish(posted ? { status: "UNKNOWN", reason: "RECEIPT_UNCONFIRMED", claimToken: null }
      : { status: "READY", reason: quota ? "QUOTA_PAUSED" : "PREFLIGHT_RETRY", claimToken: null, nextAttemptAt: new Date(Date.now() + (quota ? 60 : 5) * 60_000) }).catch(() => undefined);
  }
}

/** Cleanup runs even with the provider-effect flag off. It performs no API call. */
export async function cleanupSocialCommentData() {
  const now = new Date();
  const old = await prisma.socialCommentReceipt.findMany({ where: { expiresAt: { lte: now } }, take: 100, select: { id: true, tenantId: true } });
  for (const row of old) await prisma.socialCommentReceipt.deleteMany({ where: { tenantId: row.tenantId, id: row.id, expiresAt: { lte: now } } });
  const interrupted = await prisma.socialCommentReceipt.findMany({ where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - 10 * 60_000) } }, take: 20, select: { id: true, tenantId: true } });
  for (const row of interrupted) await prisma.socialCommentReceipt.updateMany({ where: { tenantId: row.tenantId, id: row.id, status: "SENDING" }, data: { status: "UNKNOWN", reason: "INTERRUPTED_DISPATCH", claimToken: null } });
  const revoked = await prisma.$queryRaw<Array<{ id: string; tenantId: string }>>`
    SELECT s."id", s."tenantId" FROM "SocialCommentSettings" s LEFT JOIN "SocialAccount" a
      ON a."id" = s."accountId" AND a."tenantId" = s."tenantId"
    WHERE a."id" IS NULL OR (a."status" <> 'CONNECTED' AND (s."enabled" = true OR EXISTS (
      SELECT 1 FROM "SocialCommentReceipt" r WHERE r."tenantId" = s."tenantId" AND r."settingsId" = s."id"
    ))) LIMIT 20`;
  for (const row of revoked) await prisma.$transaction(async tx => {
    await lockSocialCommentSettings(tx, row.tenantId, row.id);
    const saved = await tx.socialCommentSettings.findFirst({ where: { tenantId: row.tenantId, id: row.id } });
    if (!saved) return;
    const account = await tx.socialAccount.findFirst({ where: { tenantId: row.tenantId, id: saved.accountId } });
    if (account?.status === "CONNECTED") return;
    await tx.socialCommentReceipt.deleteMany({ where: { tenantId: row.tenantId, settingsId: row.id } });
    if (!account) {
      await tx.socialCommentRule.deleteMany({ where: { tenantId: row.tenantId, settingsId: row.id } });
      await tx.socialCommentSettings.deleteMany({ where: { tenantId: row.tenantId, id: row.id } });
    } else await tx.socialCommentSettings.updateMany({ where: { tenantId: row.tenantId, id: row.id }, data: { enabled: false, enabledAt: null, accountFingerprint: null, errorCode: "ACCOUNT_DISCONNECTED" } });
  });
}

export async function scanSocialCommentAutomation() {
  await cleanupSocialCommentData();
  if (!socialCommentsEnabled()) return;
  const now = new Date();
  const settings = await prisma.socialCommentSettings.findMany({ where: { enabled: true, AND: [
    { OR: [{ nextPollAt: null }, { nextPollAt: { lte: now } }] }, { OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lt: now } }] },
  ] }, orderBy: { nextPollAt: "asc" }, take: 5, select: { id: true, tenantId: true } });
  for (const row of settings) await pollSocialComments(row.tenantId, row.id);
  const pending = await prisma.socialCommentReceipt.findMany({ where: { status: "READY", nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true, tenantId: true } });
  for (const row of pending) await dispatchSocialComment(row.tenantId, row.id);
}
