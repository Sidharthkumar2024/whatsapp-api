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
  reducePublishResults,
  type PostRow,
  type PublishTargetResult,
} from "./socialPostCore";
import { dispatchOne } from "./socialDispatch";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";

// =====================================================================
// Social publish worker — periodically publishes scheduled posts whose time has
// come, dispatching each target through the socialDispatch boundary and writing
// per-target results + a final status back to the post. Also exposes a manual
// "publish now" used by the UI. Mirrors the SLA worker (BullMQ job scheduler).
// =====================================================================

const SCAN_INTERVAL_MS = 60_000;
const SCAN_JOB_NAME = "social-publish-scan";

/** Publish one post: dispatch every target, then reduce to PUBLISHED / FAILED. */
export async function publishPost(postId: string): Promise<void> {
  const post = await prisma.socialPost.findUnique({ where: { id: postId } });
  if (!post) return;
  await prisma.socialPost.update({
    where: { id: postId },
    data: { status: "PUBLISHING" as never },
  });

  const accounts = await prisma.socialAccount.findMany({
    where: { tenantId: post.tenantId, id: { in: post.targetAccountIds } },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));

  const results: PublishTargetResult[] = [];
  for (const id of post.targetAccountIds) {
    const a = byId.get(id);
    if (!a) {
      results.push({ accountId: id, ok: false, error: "account not found" });
      continue;
    }
    if (a.status !== "CONNECTED") {
      results.push({ accountId: id, ok: false, error: "account not connected" });
      continue;
    }
    results.push(
      await dispatchOne(
        {
          id: a.id,
          platform: a.platform,
          handle: a.handle,
          hasToken: Boolean(a.accessToken),
          token: a.accessToken ? decryptTokenIfNeeded(a.accessToken) ?? undefined : undefined,
          externalId: a.externalId,
        },
        { caption: post.caption, mediaUrls: post.mediaUrls },
      ),
    );
  }

  const reduced = reducePublishResults(results);
  await prisma.socialPost.update({
    where: { id: postId },
    data: {
      status: reduced.status as never,
      results: reduced.results as unknown as Prisma.InputJsonValue,
    },
  });
}

/** Tenant-scoped manual publish (UI "Publish now"). */
export async function publishPostNow(tenantId: string, postId: string): Promise<void> {
  const post = await prisma.socialPost.findFirst({ where: { id: postId, tenantId } });
  if (!post) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Post not found.");
  await publishPost(postId);
}

/** Publish all SCHEDULED posts that are now due. Returns how many were processed. */
export async function publishDuePosts(now: Date): Promise<number> {
  const candidates = await prisma.socialPost.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: now } },
  });
  const due = dueScheduledPosts(candidates as unknown as PostRow[], now);
  for (const p of due) await publishPost(p.id);
  return due.length;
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
