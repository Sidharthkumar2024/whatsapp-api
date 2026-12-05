import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { getCommentAutomationQueue, getQueueConnection, QueueNames, trackWorker } from "../lib/queue";
import { processEnhancedCommentReply, reconcileStaleEnhancedComments } from "./enhancedCommentAutomation.service";

let worker: Worker | null = null;
let starting: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycle = 0;

/** Bounded system outbox scan; each processing query below retains its tenant. */
export async function scanEnhancedCommentReplies(): Promise<void> {
  await reconcileStaleEnhancedComments();
  const pending = await prisma.commentReplyLog.findMany({ where: { processingStatus: "PENDING" }, orderBy: { createdAt: "asc" }, take: 20, select: { tenantId: true, id: true } });
  for (const row of pending) await processEnhancedCommentReply(row.tenantId, row.id);
}

export async function startCommentAutomationWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const generation = lifecycle;
  const attempt = (async () => {
    try {
      await getCommentAutomationQueue().upsertJobScheduler("comment-automation-outbox", { every: 10_000 }, { name: "comment-automation-outbox", data: { kind: "scan" } });
      if (generation !== lifecycle) return;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      worker = new Worker(QueueNames.COMMENT_AUTOMATION, scanEnhancedCommentReplies, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", error => console.warn("[comment-automation] worker error", error.message));
      trackWorker(worker);
    } catch {
      if (generation !== lifecycle) return;
      console.warn("[comment-automation] Redis unavailable; durable comment outbox retained.");
      if (!retryTimer) { retryTimer = setTimeout(() => { retryTimer = null; void startCommentAutomationWorker().catch(() => undefined); }, 30_000); retryTimer.unref(); }
    }
  })();
  starting = attempt;
  try { await attempt; } finally { if (starting === attempt) starting = null; }
}

export function stopCommentAutomationWorker(): void {
  lifecycle += 1;
  starting = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (worker) { void worker.close(); worker = null; }
}
