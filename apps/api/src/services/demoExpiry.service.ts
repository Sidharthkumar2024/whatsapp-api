// ============================================================================
// Demo workspace expiry worker (T-034).
//
// Two-stage lifecycle instead of instant deletion:
//   1. expired            → tenant SUSPENDED (demo stops working, data kept)
//   2. expired > 14 days  → tenant deleted (cascade wipes the workspace)
// The grace window is the partner's "prospect went quiet, then came back"
// insurance — a suspended demo can still be renewed (un-suspends via
// renew) or converted to paid (convertDemoToPaid reactivates it).
// Runs daily on its own queue.
// ============================================================================

import { Worker } from "bullmq";
import { prisma, TenantStatus } from "@nexaflow/db";
import {
  getQueueConnection,
  getDemoExpiryQueue,
  QueueNames,
  trackWorker,
  type DemoExpiryJobData,
} from "../lib/queue";

const SWEEP_INTERVAL_MS = Number(
  process.env.DEMO_EXPIRY_SWEEP_INTERVAL_MS ?? `${24 * 60 * 60 * 1000}`,
);
const DELETE_GRACE_DAYS = Number(process.env.DEMO_DELETE_GRACE_DAYS ?? "14");
const SWEEP_JOB_NAME = "demo-expiry-sweep";

export interface DemoExpirySweepResult {
  suspended: number;
  deleted: number;
}

/** One pass: suspend newly-expired demos, delete long-expired ones. */
export async function sweepExpiredDemos(
  now = new Date(),
): Promise<DemoExpirySweepResult> {
  const result: DemoExpirySweepResult = { suspended: 0, deleted: 0 };

  // Stage 1 — suspend expired-but-recent demos whose tenant is still live.
  const graceCutoff = new Date(
    now.getTime() - DELETE_GRACE_DAYS * 24 * 60 * 60 * 1000,
  );
  const toSuspend = await prisma.demoTenant.findMany({
    where: {
      expiresAt: { lte: now, gt: graceCutoff },
      tenant: { status: TenantStatus.ACTIVE },
    },
    select: { tenantId: true },
  });
  for (const demo of toSuspend) {
    try {
      await prisma.tenant.update({
        where: { id: demo.tenantId },
        data: { status: TenantStatus.SUSPENDED },
      });
      result.suspended += 1;
    } catch (err) {
      console.warn(
        `[demo-expiry] suspend failed for tenant ${demo.tenantId}:`,
        (err as Error).message,
      );
    }
  }

  // Stage 2 — delete demos past the grace window (cascade wipes data).
  const toDelete = await prisma.demoTenant.findMany({
    where: { expiresAt: { lte: graceCutoff } },
    select: { tenantId: true },
  });
  for (const demo of toDelete) {
    try {
      await prisma.tenant.delete({ where: { id: demo.tenantId } });
      result.deleted += 1;
    } catch (err) {
      console.warn(
        `[demo-expiry] delete failed for tenant ${demo.tenantId}:`,
        (err as Error).message,
      );
    }
  }

  return result;
}

let demoExpiryWorker: Worker<DemoExpiryJobData> | null = null;

export async function startDemoExpiryWorker(): Promise<void> {
  if (demoExpiryWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[demo-expiry] database unavailable; worker not started.");
    return;
  }
  const q = getDemoExpiryQueue();
  try {
    await q.removeJobScheduler(SWEEP_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SWEEP_JOB_NAME,
      { every: SWEEP_INTERVAL_MS },
      { name: SWEEP_JOB_NAME, data: { kind: "sweep" } },
    );
  } catch (err) {
    console.warn(
      "[demo-expiry] could not register scheduler:",
      (err as Error).message,
    );
    return;
  }
  demoExpiryWorker = new Worker<DemoExpiryJobData>(
    QueueNames.DEMO_EXPIRY,
    async () => {
      const summary = await sweepExpiredDemos();
      if (summary.suspended + summary.deleted > 0) {
        console.log(
          `[demo-expiry] suspended ${summary.suspended}, deleted ${summary.deleted} expired demo(s)`,
        );
      }
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  demoExpiryWorker.on("failed", (job, err) => {
    console.error(`[demo-expiry] job ${job?.id} failed:`, err?.message);
  });
  trackWorker(demoExpiryWorker);
}

export function stopDemoExpiryWorker(): void {
  if (!demoExpiryWorker) return;
  void demoExpiryWorker.close();
  demoExpiryWorker = null;
}
