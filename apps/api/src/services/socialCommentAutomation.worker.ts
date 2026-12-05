import { Worker } from "bullmq";
import { getQueueConnection, getSocialCommentAutomationQueue, QueueNames, trackWorker } from "../lib/queue";
import { scanSocialCommentAutomation } from "./socialCommentRuntime.service";

let worker: Worker | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
let starting: Promise<void> | null = null;
export async function startSocialCommentAutomationWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const current = generation;
  starting = (async () => {
    try {
      await getSocialCommentAutomationQueue().upsertJobScheduler("social-comment-scan", { every: 30_000 }, { name: "social-comment-scan", data: { kind: "scan" } });
      if (current !== generation) return;
      worker = new Worker(QueueNames.SOCIAL_COMMENT_AUTOMATION, scanSocialCommentAutomation, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", () => console.warn("[social-comments] worker unavailable; durable work retained."));
      trackWorker(worker);
    } catch {
      if (current !== generation || retry) return;
      retry = setTimeout(() => { retry = null; void startSocialCommentAutomationWorker(); }, 30_000); retry.unref();
    }
  })();
  try { await starting; } finally { starting = null; }
}
export async function stopSocialCommentAutomationWorker() {
  generation += 1; if (retry) clearTimeout(retry); retry = null;
  const closing = worker; worker = null;
  if (closing) await closing.close();
  if (starting) await starting;
}
