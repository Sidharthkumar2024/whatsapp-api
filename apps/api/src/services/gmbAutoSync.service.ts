// ============================================================================
// GMB auto-sync worker — makes reviews + insights AUTOMATIC.
//
// Before this worker, `syncGoogleReviewsForLocation` only ran when a
// customer clicked "Sync now", and insights had no Google fetch at all.
// Now every CONNECTED location with a Google credential gets:
//   - reviews pulled from the Business Profile API, and
//   - a 30-day insights snapshot from the Performance API,
// on a fixed cadence with zero customer action.
//
// Piggybacks on the gmb-post-publisher queue with a distinct job name
// (same pattern the wallet alerts worker uses on wallet-reconciliation)
// — no new queue plumbing. Per-location failures are logged and skipped;
// one broken credential can't stall the fleet. Every Google call is
// already logged to GoogleApiLog by googleJson, so the admin API monitor
// shows sync health per tenant.
// ============================================================================

import { Worker } from "bullmq";
import { prisma, GmbLocationStatus } from "@nexaflow/db";
import {
  getQueueConnection,
  getGmbPostPublisherQueue,
  trackWorker,
  type GmbPostPublisherJobData,
} from "../lib/queue";
import {
  syncGoogleReviewsForLocation,
  syncGoogleInsightsForLocation,
} from "./gmbGoogle.service";

const SYNC_INTERVAL_MS = Number(
  process.env.GMB_AUTO_SYNC_INTERVAL_MS ?? `${6 * 60 * 60 * 1000}`,
); // every 6 hours by default
const SYNC_JOB_NAME = "gmb-auto-sync";
const MAX_LOCATIONS_PER_SWEEP = 200;

export interface GmbAutoSyncSummary {
  locations: number;
  reviewsSynced: number;
  insightsSynced: number;
  failed: number;
}

/** One pass over every Google-connected location. Exported for tests and
 *  the admin "run now" escape hatch. */
export async function sweepGmbAutoSync(): Promise<GmbAutoSyncSummary> {
  const locations = await prisma.gmbLocation.findMany({
    where: {
      status: GmbLocationStatus.CONNECTED,
      secretId: { not: null },
      placeId: { not: null },
    },
    select: { id: true, tenantId: true },
    take: MAX_LOCATIONS_PER_SWEEP,
    orderBy: { lastSyncedAt: "asc" }, // stalest first
  });

  const summary: GmbAutoSyncSummary = {
    locations: locations.length,
    reviewsSynced: 0,
    insightsSynced: 0,
    failed: 0,
  };

  for (const loc of locations) {
    let ok = false;
    try {
      await syncGoogleReviewsForLocation(loc.tenantId, loc.id);
      summary.reviewsSynced += 1;
      ok = true;
    } catch (err) {
      console.warn(
        `[gmb-auto-sync] review sync failed for location ${loc.id}:`,
        (err as Error).message,
      );
    }
    try {
      await syncGoogleInsightsForLocation(loc.tenantId, loc.id);
      summary.insightsSynced += 1;
      ok = true;
    } catch (err) {
      console.warn(
        `[gmb-auto-sync] insights sync failed for location ${loc.id}:`,
        (err as Error).message,
      );
    }
    if (ok) {
      await prisma.gmbLocation
        .update({
          where: { id: loc.id },
          data: { lastSyncedAt: new Date() },
        })
        .catch(() => undefined);
    } else {
      summary.failed += 1;
    }
  }

  return summary;
}

let gmbAutoSyncWorker: Worker<GmbPostPublisherJobData> | null = null;

export async function startGmbAutoSyncWorker(): Promise<void> {
  if (gmbAutoSyncWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[gmb-auto-sync] database unavailable; worker not started.");
    return;
  }

  const q = getGmbPostPublisherQueue();
  try {
    await q.removeJobScheduler(SYNC_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SYNC_JOB_NAME,
      { every: SYNC_INTERVAL_MS },
      { name: SYNC_JOB_NAME, data: { kind: "sweep" } },
    );
  } catch (err) {
    console.warn(
      "[gmb-auto-sync] could not register scheduler:",
      (err as Error).message,
    );
    return;
  }

  gmbAutoSyncWorker = new Worker<GmbPostPublisherJobData>(
    "gmb-post-publisher",
    async (job) => {
      if (job.name !== SYNC_JOB_NAME) return; // not ours
      const summary = await sweepGmbAutoSync();
      if (summary.locations > 0) {
        console.log(
          `[gmb-auto-sync] swept ${summary.locations} location(s): ${summary.reviewsSynced} review syncs, ${summary.insightsSynced} insight syncs, ${summary.failed} fully failed`,
        );
      }
    },
    {
      connection: getQueueConnection(),
      concurrency: 1,
    },
  );
  gmbAutoSyncWorker.on("failed", (job, err) => {
    if (job?.name !== SYNC_JOB_NAME) return;
    console.error(`[gmb-auto-sync] job ${job?.id} failed:`, err?.message);
  });
  trackWorker(gmbAutoSyncWorker);
}

export function stopGmbAutoSyncWorker(): void {
  if (!gmbAutoSyncWorker) return;
  void gmbAutoSyncWorker.close();
  gmbAutoSyncWorker = null;
}
