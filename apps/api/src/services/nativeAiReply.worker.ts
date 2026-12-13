import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { getNativeAiReplyQueue, getQueueConnection, QueueNames, trackWorker } from "../lib/queue";
import { processNativeAiReply } from "./nativeAiReply.service";
import { handChatToTeam } from "./aiLimits.service";

let worker: Worker | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let starting: Promise<void> | null = null;
let lifecycle = 0;

/** A crashed model/send claim is diagnostic work, never a retry candidate. */
export async function reconcileStaleNativeAiReplies(now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - 60 * 60_000);
  const stalled = await prisma.nativeAiReplyJob.findMany({ where: { status: { in: ["RUNNING", "SENDING"] }, updatedAt: { lt: cutoff } },
    take: 20, select: { id: true, tenantId: true, channel: true, status: true, updatedAt: true, outboundMessageId: true, flowRunId: true, inboundMessageId: true, inboundMessage: { select: { conversationId: true } } } });
  for (const job of stalled) {
    const claimed = await prisma.$transaction(async tx => {
      const result = await tx.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: job.status, updatedAt: job.updatedAt }, data: { status: "UNKNOWN", reason: "worker_interrupted_review_required" } });
      if (result.count !== 1) return { handoff: false };
      if (result.count === 1 && job.outboundMessageId) await tx.message.updateMany({ where: { id: job.outboundMessageId, conversation: { tenantId: job.tenantId }, status: "PENDING" },
        data: { status: "FAILED", failureReason: "Automatic delivery was interrupted. Check the native conversation before sending again." } });
      if (job.flowRunId) {
        // A newer inbound can already have resumed this same run. The old
        // job must not stop that turn or hand its active chat to a human.
        const stopped = await tx.flowRun.updateMany({ where: {
          id: job.flowRunId, tenantId: job.tenantId, channel: job.channel,
          nativeSourceMessageId: job.inboundMessageId, nativeTurnId: job.id,
          status: { in: ["RUNNING", "WAITING"] },
        }, data: { status: "FAILED", nativeExecutionToken: null, nativeRevision: { increment: 1 }, resumeAt: null,
          completedAt: now, error: "Native execution was interrupted. Inspect the conversation before restarting this flow." } });
        if (stopped.count !== 1) return { handoff: false };
        const effects = await tx.flowNodeExecution.findMany({ where: { tenantId: job.tenantId, runId: job.flowRunId, status: "RUNNING" }, select: { id: true, outboundMessageId: true } });
        if (effects.length) {
          await tx.flowNodeExecution.updateMany({ where: { tenantId: job.tenantId, runId: job.flowRunId, status: "RUNNING", id: { in: effects.map(effect => effect.id) } }, data: { status: "UNKNOWN" } });
          const messages = effects.flatMap(effect => effect.outboundMessageId ? [effect.outboundMessageId] : []);
          if (messages.length) await tx.message.updateMany({ where: { id: { in: messages }, conversation: { tenantId: job.tenantId }, status: "PENDING" }, data: {
            status: "FAILED", failureReason: "Automatic flow delivery was interrupted. Check the native conversation before restarting the flow.",
          } });
        }
      }
      return { handoff: true };
    });
    if (claimed.handoff) await handChatToTeam(job.tenantId, job.inboundMessage.conversationId, "agent_failed", job.channel);
  }
}

/** System outbox enumeration; each claimed job is then processed with its tenant guard. */
export async function scanNativeAiReplies(): Promise<void> {
  await reconcileStaleNativeAiReplies();
  const jobs = await prisma.nativeAiReplyJob.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true, tenantId: true } });
  for (const job of jobs) await processNativeAiReply(job.tenantId, job.id);
}

export async function startNativeAiReplyWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const generation = lifecycle;
  const attempt = (async () => {
    try {
      const queue = getNativeAiReplyQueue();
      await queue.upsertJobScheduler("native-ai-reply-outbox", { every: 10_000 }, { name: "native-ai-reply-outbox", data: { kind: "scan" } });
      // Scheduler registration can finish after shutdown or a fresh startup.
      // A superseded attempt must never attach a new consumer.
      if (generation !== lifecycle) return;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      worker = new Worker(QueueNames.NATIVE_AI_REPLIES, scanNativeAiReplies, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", error => console.warn("[native-ai-reply] worker error", error.message));
      trackWorker(worker);
    } catch {
      if (generation !== lifecycle) return;
      console.warn("[native-ai-reply] Redis unavailable; durable outbox retained.");
      if (!retryTimer) {
        retryTimer = setTimeout(() => { retryTimer = null; void startNativeAiReplyWorker().catch(() => undefined); }, 30_000);
        retryTimer.unref();
      }
    }
  })();
  starting = attempt;
  try { await attempt; }
  finally {
    if (starting === attempt) starting = null;
  }
}

export function stopNativeAiReplyWorker(): void {
  lifecycle += 1;
  starting = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (worker) { void worker.close(); worker = null; }
}
