import { Worker } from "bullmq";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  getQueueConnection,
  getSocialPublishQueue,
  QueueNames,
  trackWorker,
  type SocialPublishJobData,
} from "../lib/queue";
import {
  dueScheduledPosts,
  isSocialMp4Url,
  reducePublishResults,
  type PostRow,
  type PublishTargetResult,
} from "./socialPostCore";
import { dispatchOne } from "./socialDispatch";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertChannelAvailable } from "./channelAvailability.service";
import { publishToLinkedIn } from "./socialLinkedIn";
import { publishToYouTube } from "./socialYouTube";
import { refreshYouTubePublisherCredentials } from "./socialYouTubeOAuth.service";
import { loadYouTubeVideo, validateYouTubePost } from "./socialYouTubePost";
import { loadLinkedInAsset, validateLinkedInPost } from "./socialLinkedInPost";
import { assertLinkedInPublishClaim, assertSocialWorkspaceActive } from "./socialPublishAccess.service";
import type { LinkedInMedia } from "./socialLinkedInMedia";

// =====================================================================
// Social publish worker — periodically publishes scheduled posts whose time has
// come, dispatching each target through the socialDispatch boundary and writing
// per-target results + a final status back to the post. Also exposes a manual
// "publish now" used by the UI. Mirrors the SLA worker (BullMQ job scheduler).
// =====================================================================

const SCAN_INTERVAL_MS = 60_000;
const MEDIA_PROCESSING_LIMIT_MS = 24 * 60 * 60_000;
const SCAN_JOB_NAME = "social-publish-scan";

const VERIFY_MESSAGE = "Publishing was not confirmed. Check this post in the provider account before trying again; automatic resend is blocked.";
export interface SocialPublishOutcome { status: string; results: PublishTargetResult[] }

function receiptId(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() && value.length <= 500 ? value.trim() : undefined;
}

function uncertain(accountId: string): PublishTargetResult {
  return { accountId, ok: false, outcomeUncertain: true, error: VERIFY_MESSAGE };
}

function rejected(accountId: string, error: string): PublishTargetResult {
  return { accountId, ok: false, outcomeUncertain: false, error };
}

function pending(accountId: string, pendingProviderId: string, pendingSince: string): PublishTargetResult {
  return { accountId, ok: false, pendingProviderId, pendingSince, outcomeUncertain: false };
}

/** Old success/failure rows without a receipt or explicit rejection are unsafe to resend. */
function savedResults(raw: unknown, targetIds: string[]): Map<string, PublishTargetResult> {
  const results = new Map<string, PublishTargetResult>();
  if (raw == null) return results;
  if (!Array.isArray(raw)) return new Map(targetIds.map(id => [id, uncertain(id)]));
  for (const value of raw) {
    if (!value || typeof value !== "object" || typeof value.accountId !== "string" || !targetIds.includes(value.accountId)) continue;
    const id = value.accountId;
    if (results.get(id)?.ok) continue;
    const providerPostId = receiptId(value.providerPostId);
    const pendingProviderId = receiptId(value.pendingProviderId);
    if (value.ok === false && value.outcomeUncertain === false && pendingProviderId &&
      typeof value.pendingSince === "string" && Number.isFinite(Date.parse(value.pendingSince))) {
      results.set(id, pending(id, pendingProviderId, value.pendingSince));
      continue;
    }
    results.set(id, value.ok === true && providerPostId
      ? { accountId: id, ok: true, providerPostId, outcomeUncertain: false }
      : value.ok === false && value.outcomeUncertain === false
        ? rejected(id, "The previous attempt was rejected. Review the account and post before retrying.")
        : uncertain(id));
  }
  return results;
}

function nextRevision(previous: Date): Date {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

async function runPublish(postId: string, options: { tenantId?: string; dueAt?: Date } = {}): Promise<{ claimed: boolean; outcome: SocialPublishOutcome | null }> {
  const post = await prisma.socialPost.findFirst({ where: { id: postId, ...(options.tenantId && { tenantId: options.tenantId }) } });
  if (!post) {
    if (options.tenantId) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Post not found.");
    return { claimed: false, outcome: null };
  }
  const targetIds = [...new Set(post.targetAccountIds)];
  const results = savedResults(post.results, targetIds);
  const snapshot = () => targetIds.flatMap(id => results.has(id) ? [results.get(id)!] : []);
  const resuming = post.status === "PROCESSING";
  if (post.status === "PUBLISHED") return { claimed: false, outcome: { status: post.status, results: snapshot() } };
  if (post.status === "PUBLISHING") {
    if (options.tenantId) throw new ApiError(ErrorCodes.CONFLICT, 409, "This post is publishing or awaiting confirmation. Check the provider before retrying.");
    return { claimed: false, outcome: null };
  }
  if (resuming && !options.dueAt) return { claimed: false, outcome: { status: post.status, results: snapshot() } };
  if (options.dueAt && (resuming
    ? options.dueAt.getTime() - post.updatedAt.getTime() < SCAN_INTERVAL_MS
    : post.status !== "SCHEDULED" || !post.scheduledAt || post.scheduledAt > options.dueAt)) return { claimed: false, outcome: null };
  if (options.tenantId && [...results.values()].some(result => result.outcomeUncertain)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, VERIFY_MESSAGE);
  }

  let revision = nextRevision(post.updatedAt);
  const claimed = await prisma.socialPost.updateMany({
    where: { id: post.id, tenantId: post.tenantId, status: post.status, updatedAt: post.updatedAt,
      ...(options.dueAt && !resuming && { scheduledAt: { lte: options.dueAt } }) },
    data: { status: "PUBLISHING", updatedAt: revision },
  });
  if (claimed.count !== 1) {
    if (options.tenantId) throw new ApiError(ErrorCodes.CONFLICT, 409, "The post changed or another publisher claimed it. Refresh before trying again.");
    return { claimed: false, outcome: null };
  }

  async function checkpoint(status: "PUBLISHING" | "PUBLISHED" | "FAILED" | "PROCESSING" = "PUBLISHING") {
    const next = nextRevision(revision);
    const saved = await prisma.socialPost.updateMany({
      where: { id: post!.id, tenantId: post!.tenantId, status: "PUBLISHING", updatedAt: revision },
      data: { status, results: snapshot() as unknown as Prisma.InputJsonValue, updatedAt: next },
    });
    if (saved.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Publishing ownership changed. Check the provider before retrying.");
    revision = next;
  }

  const accounts = await prisma.socialAccount.findMany({ where: { tenantId: post.tenantId, id: { in: targetIds } } });
  const byId = new Map(accounts.map(account => [account.id, account]));
  for (const id of targetIds) {
    const previous = results.get(id);
    if (previous?.ok || previous?.outcomeUncertain) continue;
    if (resuming && !previous?.pendingProviderId) continue;
    if (previous?.pendingSince && Date.now() - Date.parse(previous.pendingSince) >= MEDIA_PROCESSING_LIMIT_MS) {
      results.set(id, rejected(id, "The provider media container expired before it could publish. Retry to upload again."));
      continue;
    }
    const account = byId.get(id);
    if (!account || account.status !== "CONNECTED" || !account.externalId) {
      results.set(id, rejected(id, "The publishing account is missing, disconnected or incomplete."));
      await checkpoint();
      continue;
    }
    const isMeta = account.platform === "FACEBOOK" || account.platform === "INSTAGRAM";
    if (!isMeta && account.platform !== "LINKEDIN" && account.platform !== "YOUTUBE") {
      results.set(id, rejected(id, "Live publishing is not configured for this platform."));
      await checkpoint();
      continue;
    }
    if (isMeta && post.format === "VIDEO" && (post.mediaUrls.length !== 1 || !isSocialMp4Url(post.mediaUrls[0]))) {
      results.set(id, rejected(id, "Choose one MP4 video with a public HTTPS link."));
      continue;
    }
    if (account.platform === "LINKEDIN" && (
      !account.oauthAccessExpiresAt || account.oauthAccessExpiresAt.getTime() <= Date.now())) {
      results.set(id, rejected(id, "LinkedIn requires an active connection. Reconnect or update the post."));
      continue;
    }
    let token: string | undefined;
    let youtube: ReturnType<typeof validateYouTubePost> & { channelId: string; video: Buffer } | undefined;
    let linkedInMedia: LinkedInMedia | undefined;
    try {
      await assertSocialWorkspaceActive(post.tenantId);
      if (account.platform === "FACEBOOK" || account.platform === "INSTAGRAM") await assertChannelAvailable(account.platform, post.tenantId);
      if (account.platform === "YOUTUBE") {
        if (!account.oauthRefreshToken || post.format !== "VIDEO" || targetIds.length !== 1) throw new Error("A single authorized YouTube channel is required.");
        const validated = validateYouTubePost(post);
        const video = await loadYouTubeVideo(validated.asset);
        const credential = await refreshYouTubePublisherCredentials({ channelId: account.externalId, encryptedRefreshToken: account.oauthRefreshToken });
        youtube = { ...validated, channelId: credential.channelId, video };
        token = credential.token;
      } else {
        token = decryptTokenIfNeeded(account.accessToken) ?? undefined;
        if (account.platform === "LINKEDIN") {
          if (targetIds.length !== 1) throw new Error("Choose one LinkedIn profile.");
          const asset = validateLinkedInPost(post, true);
          if (asset) linkedInMedia = await loadLinkedInAsset(asset);
        }
      }
      if (!token) throw new Error("Publishing credentials unavailable.");
    } catch {
      results.set(id, rejected(id, "Publishing access is unavailable. Review the channel and account setup."));
      await checkpoint();
      continue;
    }
    // Persist before the external write. A crash or lost receipt must not replay it.
    results.set(id, uncertain(id));
    await checkpoint();
    try {
      let result: PublishTargetResult;
      if (youtube) {
        result = await publishToYouTube({ id, token, channelId: youtube.channelId },
          { title: youtube.title, description: post.caption, ...youtube.options, video: youtube.video, due: true });
      } else if (account.platform === "LINKEDIN") {
        result = await publishToLinkedIn({ id, token, authorUrn: account.externalId }, { commentary: post.caption, title: post.title, due: true,
          media: linkedInMedia, pendingProviderId: previous?.pendingProviderId,
          beforePublish: () => assertLinkedInPublishClaim({ tenantId: post.tenantId, postId: post.id, revision, accountId: id, accountRevision: account.updatedAt, authorUrn: account.externalId! }) });
      } else {
        result = await dispatchOne({ id, platform: account.platform, handle: account.handle, hasToken: true, token, externalId: account.externalId },
          { caption: post.caption, locationId: post.locationId, mediaUrls: post.mediaUrls,
            ...(post.format === "VIDEO" && { format: post.format, title: post.title }),
            ...(previous?.pendingProviderId && { pendingProviderId: previous.pendingProviderId }) });
      }
      const providerPostId = receiptId(result.providerPostId);
      const pendingProviderId = receiptId(result.pendingProviderId);
      results.set(id, result.ok && providerPostId && !result.outcomeUncertain
        ? { accountId: id, ok: true, providerPostId, outcomeUncertain: false }
        : !result.ok && pendingProviderId && !result.outcomeUncertain
          ? pending(id, pendingProviderId, previous?.pendingSince ?? new Date().toISOString())
        : result.outcomeUncertain || result.ok
          ? uncertain(id)
          : rejected(id, "The provider rejected this post. Review its requirements and account setup before retrying."));
    } catch {
      results.set(id, uncertain(id));
    }
    await checkpoint();
  }
  const reduced = reducePublishResults(snapshot());
  await checkpoint(reduced.status);
  return { claimed: true, outcome: reduced };
}

/** Trusted internal caller; the conditional claim still prevents duplicate dispatch. */
export async function publishPost(postId: string): Promise<void> { await runPublish(postId); }

/** Tenant-scoped manual publish (UI "Publish now"). */
export async function publishPostNow(tenantId: string, postId: string): Promise<SocialPublishOutcome> {
  const result = await runPublish(postId, { tenantId });
  return result.outcome!;
}

/** Publish all SCHEDULED posts that are now due. Returns how many were processed. */
export async function publishDuePosts(now: Date): Promise<number> {
  const candidates = await prisma.socialPost.findMany({
    where: { OR: [
      { status: "SCHEDULED", scheduledAt: { lte: now } },
      { status: "PROCESSING", updatedAt: { lte: new Date(now.getTime() - SCAN_INTERVAL_MS) } },
    ] },
  });
  const due = [...dueScheduledPosts(candidates as unknown as PostRow[], now), ...candidates.filter(post => post.status === "PROCESSING")];
  let processed = 0;
  for (const post of due) if ((await runPublish(post.id, { dueAt: now })).claimed) processed += 1;
  return processed;
}

let worker: Worker<SocialPublishJobData> | null = null;

export async function startSocialPublishWorker(): Promise<void> {
  if (worker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[social-publish] database unavailable; worker not started.");
    return;
  }

  const q = getSocialPublishQueue();
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
  } catch (err) {
    console.warn(
      "[social-publish] could not register scan scheduler (Redis unavailable?)",
      (err as Error).message,
    );
    return;
  }

  worker = new Worker<SocialPublishJobData>(
    QueueNames.SOCIAL_PUBLISH,
    async () => {
      await publishDuePosts(new Date());
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  worker.on("failed", (job, err) => {
    console.error(`[social-publish] job ${job?.id} failed:`, err?.message);
  });
  worker.on("error", (err) => {
    console.error("[social-publish] worker error:", err.message);
  });
  trackWorker(worker);
}

export function stopSocialPublishWorker(): void {
  if (worker) {
    void worker.close();
    worker = null;
  }
}
