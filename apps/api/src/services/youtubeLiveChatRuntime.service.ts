import { randomUUID } from "node:crypto";
import { prisma, type Prisma, type YouTubeLiveChatSettings, type YouTubeLiveChatReceipt } from "@nexaflow/db";
import { assertSocialCommentActor } from "./socialCommentActor.service";
import { refreshYouTubeLiveChatCredentials } from "./socialYouTubeOAuth.service";
import { hasYouTubeLiveGrant, lockYouTubeLiveSettings, youtubeLiveAccount } from "./youtubeLiveChat.service";
import { commentHash, liveMessageEligible, matchYouTubeLiveRule, parseYouTubeLiveRules, socialCommentAccountFingerprint, youtubeLiveChatEnabled, YOUTUBE_LIVE_RETENTION_MS } from "./youtubeLiveChatCore";
import { inspectYouTubeLiveVideo, listYouTubeLiveChatMessages, sendYouTubeLiveChatText, YouTubeLiveChatError } from "./youtubeLiveChatTransport";

async function authorized(row: YouTubeLiveChatSettings, db: Prisma.TransactionClient | typeof prisma = prisma) {
  if (!youtubeLiveChatEnabled() || !row.enabled || !row.enabledAt || !row.consentAt || !row.enabledByUserId || !row.liveChatId) throw new Error("POLICY_STOPPED");
  await assertSocialCommentActor({ tenantId: row.tenantId, userId: row.enabledByUserId }, db);
  const account = await youtubeLiveAccount(row.tenantId, row.accountId, db);
  if (!hasYouTubeLiveGrant(account) || account.externalId !== row.channelId || socialCommentAccountFingerprint(account) !== row.accountFingerprint) throw new Error("CONNECTION_CHANGED");
  await assertSocialCommentActor({ tenantId: row.tenantId, userId: account.oauthAuthorizedUserId! }, db);
  return account;
}
async function credentials(row: YouTubeLiveChatSettings) {
  const account = await authorized(row);
  return refreshYouTubeLiveChatCredentials({ channelId: row.channelId, encryptedRefreshToken: account.oauthRefreshToken!, grantedScopes: account.oauthGrantedScopes });
}
async function pause(row: YouTubeLiveChatSettings, token: string, reason: string, ended = false) {
  await prisma.$transaction(async tx => {
    await lockYouTubeLiveSettings(tx, row.tenantId, row.id);
    const stopped = await tx.youTubeLiveChatSettings.updateMany({ where: { id: row.id, tenantId: row.tenantId, pollLeaseToken: token, policyRevision: row.policyRevision }, data: {
      enabled: false, nextPollAt: null, pollLeaseToken: null, pollLeaseUntil: null, errorCode: reason, ...(ended && { endedAt: new Date() }),
    } });
    if (stopped.count) await tx.youTubeLiveChatReceipt.updateMany({ where: { tenantId: row.tenantId, settingsId: row.id, status: "READY" }, data: { status: "HANDOFF", reason } });
  });
}
export async function pollYouTubeLiveChat(row: YouTubeLiveChatSettings) {
  const token = randomUUID(), now = new Date();
  const claimed = await prisma.youTubeLiveChatSettings.updateMany({ where: { id: row.id, tenantId: row.tenantId, enabled: true, policyRevision: row.policyRevision,
    OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lte: now } }], nextPollAt: { lte: now } }, data: { pollLeaseToken: token, pollLeaseUntil: new Date(now.getTime() + 90_000), lastPollAt: now } });
  if (!claimed.count) return;
  try {
    const access = await credentials(row);
    const video = await inspectYouTubeLiveVideo(access.token, row.videoId, row.channelId);
    if (video.liveChatId !== row.liveChatId) throw new YouTubeLiveChatError("ENDED");
    const page = await listYouTubeLiveChatMessages(access.token, row.liveChatId!, row.channelId, row.pollPageToken);
    if (!page.nextPageToken) throw new YouTubeLiveChatError("INVALID");
    await prisma.$transaction(async tx => {
      await lockYouTubeLiveSettings(tx, row.tenantId, row.id);
      const current = await tx.youTubeLiveChatSettings.findFirst({ where: { id: row.id, tenantId: row.tenantId, enabled: true, pollLeaseToken: token, policyRevision: row.policyRevision } });
      if (!current) return;
      await authorized(current, tx);
      const rules = parseYouTubeLiveRules(current.rules), recordedAt = new Date();
      const receipts = page.items.filter(item => liveMessageEligible(item.publishedAt, current.enabledAt, recordedAt)).map(item => {
        const rule = matchYouTubeLiveRule(rules, item.text);
        return { tenantId: row.tenantId, settingsId: row.id, accountId: row.accountId, channelId: row.channelId, videoId: row.videoId, liveChatId: row.liveChatId!,
          messageId: item.messageId, authorChannelId: item.authorChannelId, publishedAt: item.publishedAt, messageText: item.text, messageHash: commentHash(item.text),
          ruleKey: rule?.key ?? null, settingsRevision: row.policyRevision, replyText: rule?.replyText ?? null,
          status: rule ? "READY" as const : "SKIPPED" as const, reason: rule ? null : "NO_KEYWORD_MATCH", expiresAt: new Date(recordedAt.getTime() + YOUTUBE_LIVE_RETENTION_MS) };
      });
      if (receipts.length) await tx.youTubeLiveChatReceipt.createMany({ data: receipts, skipDuplicates: true });
      await tx.youTubeLiveChatSettings.updateMany({ where: { id: row.id, tenantId: row.tenantId, pollLeaseToken: token, policyRevision: row.policyRevision }, data: {
        pollPageToken: page.nextPageToken, nextPollAt: new Date(recordedAt.getTime() + page.pollingIntervalMillis), pollLeaseToken: null, pollLeaseUntil: null, lastSuccessAt: recordedAt, errorCode: null,
      } });
    });
  } catch (error) {
    const code = error instanceof YouTubeLiveChatError ? error.code : error instanceof Error && ["CONNECTION_CHANGED", "POLICY_STOPPED"].includes(error.message) ? error.message : "ACCESS_CHECK_FAILED";
    if (code === "QUOTA" || code === "UNAVAILABLE") {
      await prisma.youTubeLiveChatSettings.updateMany({ where: { id: row.id, tenantId: row.tenantId, pollLeaseToken: token, policyRevision: row.policyRevision }, data: {
        nextPollAt: new Date(Date.now() + (code === "QUOTA" ? 15 * 60_000 : 60_000)), pollLeaseToken: null, pollLeaseUntil: null, errorCode: code,
      } });
    } else await pause(row, token, code, code === "ENDED" || code === "DISABLED");
  }
}
async function claimLiveReply(receipt: YouTubeLiveChatReceipt) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`youtube-live-dispatch:${receipt.tenantId}:${receipt.accountId}`}, 0))`;
    const current = await tx.youTubeLiveChatReceipt.findFirst({ where: { id: receipt.id, tenantId: receipt.tenantId, status: "READY", nextAttemptAt: { lte: new Date() } } });
    if (!current) return null;
    await lockYouTubeLiveSettings(tx, current.tenantId, current.settingsId);
    const settings = await tx.youTubeLiveChatSettings.findFirst({ where: { id: current.settingsId, tenantId: current.tenantId } });
    const rule = settings && parseYouTubeLiveRules(settings.rules).find(rule => rule.key === current.ruleKey && rule.enabled);
    try {
      if (!settings || settings.policyRevision !== current.settingsRevision || settings.liveChatId !== current.liveChatId || settings.videoId !== current.videoId ||
        settings.accountId !== current.accountId || settings.channelId !== current.channelId || !rule || rule.replyText !== current.replyText || !liveMessageEligible(current.publishedAt, settings.enabledAt)) throw new Error("POLICY_CHANGED_OR_EXPIRED");
      await authorized(settings, tx);
    } catch {
      await tx.youTubeLiveChatReceipt.updateMany({ where: { id: current.id, tenantId: current.tenantId, status: "READY" }, data: { status: "HANDOFF", reason: "POLICY_CHANGED_OR_EXPIRED" } }); return null;
    }
    const attempts = await tx.youTubeLiveChatReceipt.count({ where: { tenantId: current.tenantId, settingsId: current.settingsId, claimedAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (attempts >= settings!.dailyCap) {
      await tx.youTubeLiveChatReceipt.updateMany({ where: { id: current.id, tenantId: current.tenantId, status: "READY" }, data: { status: "HANDOFF", reason: "DAILY_CAP_REACHED" } }); return null;
    }
    const sending = await tx.youTubeLiveChatReceipt.findFirst({ where: { tenantId: current.tenantId, accountId: current.accountId, status: "SENDING" }, select: { id: true } });
    if (sending) {
      await tx.youTubeLiveChatReceipt.updateMany({ where: { id: current.id, tenantId: current.tenantId, status: "READY" }, data: { nextAttemptAt: new Date(Date.now() + 1000) } }); return null;
    }
    const cutoff = new Date(Date.now() - 10_000);
    const recent = await tx.youTubeLiveChatReceipt.findFirst({ where: { tenantId: current.tenantId, accountId: current.accountId, claimedAt: { not: null },
      OR: [{ claimedAt: { gte: cutoff } }, { updatedAt: { gte: cutoff } }] }, orderBy: { updatedAt: "desc" }, select: { claimedAt: true, updatedAt: true } });
    if (recent?.claimedAt) {
      const finishedAt = Math.max(recent.claimedAt.getTime(), recent.updatedAt.getTime());
      await tx.youTubeLiveChatReceipt.updateMany({ where: { id: current.id, tenantId: current.tenantId, status: "READY" }, data: { nextAttemptAt: new Date(finishedAt + 10_000) } }); return null;
    }
    const claimToken = randomUUID();
    const claimed = await tx.youTubeLiveChatReceipt.updateMany({ where: { id: current.id, tenantId: current.tenantId, status: "READY" }, data: { status: "SENDING", claimToken, claimedAt: new Date() } });
    return claimed.count ? { receipt: current, settings: settings!, claimToken } : null;
  });
}
export async function dispatchYouTubeLiveReply(receipt: YouTubeLiveChatReceipt) {
  const claim = await claimLiveReply(receipt); if (!claim) return;
  let attempted = false;
  try {
    const access = await credentials(claim.settings);
    const video = await inspectYouTubeLiveVideo(access.token, claim.receipt.videoId, claim.receipt.channelId);
    if (video.liveChatId !== claim.receipt.liveChatId) throw new Error("BROADCAST_CHANGED");
    const outcome = await sendYouTubeLiveChatText(access.token, claim.receipt.liveChatId, claim.receipt.replyText!, claim.receipt.channelId, async () => {
      await prisma.$transaction(async tx => {
        await lockYouTubeLiveSettings(tx, claim.settings.tenantId, claim.settings.id);
        const current = await tx.youTubeLiveChatSettings.findFirst({ where: { id: claim.settings.id, tenantId: claim.settings.tenantId } });
        if (!current || current.policyRevision !== claim.receipt.settingsRevision || current.liveChatId !== claim.receipt.liveChatId || !liveMessageEligible(claim.receipt.publishedAt, current.enabledAt)) throw new Error("POLICY_CHANGED");
        await authorized(current, tx);
        const stillClaimed = await tx.youTubeLiveChatReceipt.count({ where: { id: claim.receipt.id, tenantId: claim.receipt.tenantId, status: "SENDING", claimToken: claim.claimToken } });
        if (!stillClaimed) throw new Error("CLAIM_CHANGED");
      });
      attempted = true;
    });
    await prisma.youTubeLiveChatReceipt.updateMany({ where: { id: claim.receipt.id, tenantId: claim.receipt.tenantId, status: "SENDING", claimToken: claim.claimToken }, data: {
      status: outcome.status, reason: "reason" in outcome ? outcome.reason : null,
      ...("providerReplyId" in outcome && { providerReplyId: outcome.providerReplyId, sentAt: new Date() }),
    } });
  } catch {
    // A persistence failure after an accepted/uncertain POST must also stay UNKNOWN.
    await prisma.youTubeLiveChatReceipt.updateMany({ where: { id: claim.receipt.id, tenantId: claim.receipt.tenantId, status: "SENDING", claimToken: claim.claimToken }, data: { status: attempted ? "UNKNOWN" : "HANDOFF", reason: attempted ? "RECEIPT_PERSISTENCE_UNCONFIRMED" : "PRE_SEND_CHECK_FAILED" } });
  }
}
let lastMaintenanceAt = 0;
export async function scanYouTubeLiveChat() {
  const now = new Date();
  if (now.getTime() - lastMaintenanceAt >= 60_000) {
  await prisma.youTubeLiveChatReceipt.updateMany({ where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - 180_000) } }, data: { status: "UNKNOWN", reason: "INTERRUPTED_SEND_CHECK_NATIVE_CHAT" } });
  await prisma.youTubeLiveChatReceipt.deleteMany({ where: { expiresAt: { lt: now }, status: { not: "SENDING" } } });
  lastMaintenanceAt = now.getTime();
  }
  if (!youtubeLiveChatEnabled()) return;
  const settings = await prisma.youTubeLiveChatSettings.findMany({ where: { enabled: true, nextPollAt: { lte: now }, OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lte: now } }] }, orderBy: { nextPollAt: "asc" }, take: 10 });
  for (const setting of settings) await pollYouTubeLiveChat(setting);
  const receipts = await prisma.youTubeLiveChatReceipt.findMany({ where: { status: "READY", nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: "asc" }, take: 20 });
  for (const receipt of receipts) await dispatchYouTubeLiveReply(receipt);
}
