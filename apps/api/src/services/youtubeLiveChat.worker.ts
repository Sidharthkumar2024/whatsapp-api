import { Worker } from "bullmq";
import { getQueueConnection, getYouTubeLiveChatQueue, QueueNames, trackWorker } from "../lib/queue";
import { scanYouTubeLiveChat } from "./youtubeLiveChatRuntime.service";
let worker: Worker | null = null;
let starting: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
export async function startYouTubeLiveChatWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const current = generation;
  starting = (async () => {
    try {
      await getYouTubeLiveChatQueue().upsertJobScheduler("youtube-live-chat-scan", { every: 1000 }, { name: "youtube-live-chat-scan", data: { kind: "scan" } });
      if (current !== generation) return;
      worker = new Worker(QueueNames.YOUTUBE_LIVE_CHAT, scanYouTubeLiveChat, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", () => console.warn("[youtube-live] worker unavailable; durable work retained.")); trackWorker(worker);
    } catch {
      if (current !== generation || retry) return;
      retry = setTimeout(() => { retry = null; void startYouTubeLiveChatWorker(); }, 30_000); retry.unref();
    }
  })();
  try { await starting; } finally { starting = null; }
}
export async function stopYouTubeLiveChatWorker() {
  generation += 1; if (retry) clearTimeout(retry); retry = null;
  const closing = worker; worker = null; if (closing) await closing.close(); if (starting) await starting;
}
