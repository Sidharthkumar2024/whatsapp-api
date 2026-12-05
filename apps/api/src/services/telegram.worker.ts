import { Worker } from "bullmq";
import { getQueueConnection, getTelegramWorkQueue, QueueNames, trackWorker } from "../lib/queue";
import { scanTelegramWork } from "./telegramWork.service";

let worker: Worker | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
let starting: Promise<void> | null = null;

export async function startTelegramWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const current = generation;
  starting = (async () => {
    try {
      await getTelegramWorkQueue().upsertJobScheduler("telegram-scan", { every: 10_000 }, {
        name: "telegram-scan", data: { kind: "scan" },
      });
      if (current !== generation) return;
      worker = new Worker(QueueNames.TELEGRAM_WORK, scanTelegramWork, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", () => console.warn("[telegram] worker unavailable; durable work retained."));
      trackWorker(worker);
    } catch {
      if (current !== generation || retry) return;
      retry = setTimeout(() => { retry = null; void startTelegramWorker(); }, 30_000);
      retry.unref();
    }
  })();
  try { await starting; } finally { starting = null; }
}

export async function stopTelegramWorker(): Promise<void> {
  generation += 1;
  if (retry) clearTimeout(retry);
  retry = null;
  const closing = worker;
  worker = null;
  if (closing) await closing.close();
  if (starting) await starting;
}
