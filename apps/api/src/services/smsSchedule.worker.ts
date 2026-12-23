import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { getSmsScheduleQueue, getQueueConnection, QueueNames, trackWorker } from "../lib/queue";
import { processScheduledSms, reconcileStaleSmsSends } from "./smsSchedule.service";

let worker: Worker | null = null;
let starting: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
export async function scanScheduledSms(): Promise<void> {
  await reconcileStaleSmsSends();
  const rows = await prisma.smsMessage.findMany({ where: { status: "SCHEDULED", scheduledAt: { lte: new Date() } }, select: { id: true, tenantId: true }, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }], take: 50 });
  for (const row of rows) await processScheduledSms(row.tenantId, row.id);
}
export async function startSmsScheduleWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const epoch = generation;
  const attempt = (async () => {
    try {
      await getSmsScheduleQueue().upsertJobScheduler("sms-schedule-outbox", { every: 10_000 }, { name: "sms-schedule-outbox", data: { kind: "scan" } });
      if (epoch !== generation) return;
      if (retry) clearTimeout(retry); retry = null;
      worker = new Worker(QueueNames.SMS_SCHEDULES, scanScheduledSms, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", () => console.warn("[sms-schedules] worker unavailable; durable schedules retained."));
      trackWorker(worker);
    } catch {
      if (epoch !== generation) return;
      console.warn("[sms-schedules] Redis unavailable; durable schedules retained.");
      if (!retry) { retry = setTimeout(() => { retry = null; void startSmsScheduleWorker(); }, 30_000); retry.unref(); }
    }
  })();
  starting = attempt;
  try { await attempt; } finally { if (starting === attempt) starting = null; }
}
export function stopSmsScheduleWorker(): void {
  generation += 1; starting = null;
  if (retry) clearTimeout(retry); retry = null;
  if (worker) { void worker.close(); worker = null; }
}
