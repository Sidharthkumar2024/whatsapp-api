import { createHash } from "node:crypto";
import { Worker } from "bullmq";
import { Prisma, prisma } from "@nexaflow/db";
import {
  getBusinessWhatsAppAlertQueue,
  getQueueConnection,
  QueueNames,
  trackWorker,
  type BusinessWhatsAppAlertJobData,
} from "../lib/queue";

type BusinessAlert = Omit<BusinessWhatsAppAlertJobData, "recipientIds">;

const OUTBOX_SWEEP_INTERVAL_MS = 5_000;
const OUTBOX_RETRY_DELAY_MS = 30_000;
const OUTBOX_BATCH_SIZE = 25;

export async function enqueueBusinessWhatsAppAlert(input: BusinessAlert): Promise<void> {
  try {
    const { businessNotificationRecipientIds } = await import("./whatsappNotification.service");
    const recipientIds = await businessNotificationRecipientIds(input.tenantId, input.eventType);
    if (!recipientIds.length) return;
    const jobId = createHash("sha256")
      .update(JSON.stringify([input.tenantId, input.eventType, input.referenceId]))
      .digest("hex");
    await prisma.whatsAppBusinessAlertOutbox.createMany({
      data: { id: jobId, tenantId: input.tenantId, payload: { ...input, recipientIds } },
      skipDuplicates: true,
    });
  } catch (error) {
    console.warn("[business-whatsapp-alerts] outbox write failed", input.eventType, error instanceof Error ? error.name : "UnknownError");
  }
}

export async function enqueuePendingBusinessWhatsAppAlerts(): Promise<void> {
  const now = new Date();
  const pending = { enqueuedAt: null, nextAttemptAt: { lte: now } };
  const rows = await prisma.whatsAppBusinessAlertOutbox.findMany({
    where: pending,
    orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
    take: OUTBOX_BATCH_SIZE,
    select: { id: true, payload: true },
  });
  const results = await Promise.allSettled(rows.map(async ({ id, payload }) => {
    if (payload === null) return;
    // The payload is written here from the initial event and opt-in snapshot.
    const alert = payload as BusinessWhatsAppAlertJobData;
    const lease = await prisma.whatsAppBusinessAlertOutbox.updateMany({
      where: { id, ...pending },
      data: { nextAttemptAt: new Date(Date.now() + OUTBOX_RETRY_DELAY_MS) },
    });
    if (lease.count === 0) return;

    await getBusinessWhatsAppAlertQueue().add(alert.eventType, alert, { jobId: id });

    // Keep the event identity for deduplication and remove the delivery payload.
    await prisma.whatsAppBusinessAlertOutbox.updateMany({
      where: { id, enqueuedAt: null },
      data: { enqueuedAt: new Date(), payload: Prisma.DbNull },
    });
  }));
  const failed = results.filter(({ status }) => status === "rejected").length;
  if (failed) console.warn("[business-whatsapp-alerts] outbox handoff will retry", failed);
}

export async function processBusinessWhatsAppAlert(job: BusinessWhatsAppAlertJobData): Promise<void> {
  if (job.appointment) {
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: job.appointment.id,
        tenantId: job.tenantId,
        status: "CONFIRMED",
        scheduledAt: { equals: new Date(job.appointment.scheduledAt), gt: new Date() },
      },
      select: { id: true },
    });
    if (!appointment) return;
  }
  const { notifyTenantBusinessEvent } = await import("./whatsappNotification.service");
  await notifyTenantBusinessEvent(job);
}

export function startBusinessWhatsAppAlertWorker(): void {
  const worker = new Worker<BusinessWhatsAppAlertJobData>(
    QueueNames.BUSINESS_WHATSAPP_ALERTS,
    (job) => processBusinessWhatsAppAlert(job.data),
    { connection: getQueueConnection(), concurrency: 1 },
  );
  worker.on("failed", (job, error) => {
    console.error("[business-whatsapp-alerts] job failed", job?.id, error.name);
  });
  worker.on("error", (error) => {
    console.error("[business-whatsapp-alerts] worker error", error.name);
  });
  let sweeping = false;
  const sweep = () => {
    if (sweeping) return;
    sweeping = true;
    void enqueuePendingBusinessWhatsAppAlerts()
      .catch((error) => {
        console.warn("[business-whatsapp-alerts] outbox sweep failed", error instanceof Error ? error.name : "UnknownError");
      })
      .finally(() => { sweeping = false; });
  };
  const timer = setInterval(sweep, OUTBOX_SWEEP_INTERVAL_MS);
  timer.unref();
  worker.once("closing", () => clearInterval(timer));
  sweep();
  trackWorker(worker);
}
