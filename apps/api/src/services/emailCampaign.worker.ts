import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { getEmailMarketingQueue, getQueueConnection, QueueNames, trackWorker } from "../lib/queue";
import { processEmailDelivery, reconcileEmailCampaigns } from "./emailCampaign.service";

let worker: Worker | null = null;
let starting: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
export async function scanEmailMarketing(): Promise<void> {
  await reconcileEmailCampaigns();
  const rows = await prisma.emailMarketingDelivery.findMany({ where: { status: "PENDING", campaign: { status: { in: ["SCHEDULED", "RUNNING"] }, scheduledAt: { lte: new Date() } } }, select: { id: true, tenantId: true }, orderBy: { createdAt: "asc" }, take: 50 });
  for (const row of rows) await processEmailDelivery(row.tenantId, row.id);
}
export async function startEmailMarketingWorker(): Promise<void> {
  if (worker) return;
  if (starting) return starting;
  const epoch = generation;
  const attempt = (async () => {
    try {
      await getEmailMarketingQueue().upsertJobScheduler("email-marketing-outbox", { every: 10_000 }, { name: "email-marketing-outbox", data: { kind: "scan" } });
      if (epoch !== generation) return;
      if (retry) clearTimeout(retry); retry = null;
      worker = new Worker(QueueNames.EMAIL_MARKETING, scanEmailMarketing, { connection: getQueueConnection(), concurrency: 1 });
      worker.on("error", () => console.warn("[email-marketing] worker unavailable; durable campaigns retained.")); trackWorker(worker);
    } catch {
      if (epoch !== generation) return;
      console.warn("[email-marketing] Redis unavailable; durable campaigns retained.");
      if (!retry) { retry = setTimeout(() => { retry = null; void startEmailMarketingWorker(); }, 30_000); retry.unref(); }
    }
  })();
  starting = attempt; try { await attempt; } finally { if (starting === attempt) starting = null; }
}
export function stopEmailMarketingWorker(): void {
  generation += 1; starting = null;
  if (retry) clearTimeout(retry); retry = null;
  if (worker) { void worker.close(); worker = null; }
}
