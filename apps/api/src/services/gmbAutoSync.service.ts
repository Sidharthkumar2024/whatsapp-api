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
// Runs on its OWN dedicated queue (GMB_AUTO_SYNC). It previously piggybacked on
// the gmb-post-publisher queue, but multiple competing BullMQ Workers on one
// queue each receive only a share of the jobs — so an auto-sync job could be
// consumed by the post-publisher worker (which runs its own sweep and ignores
// the job name) and the sync would be silently skipped. A dedicated queue
// (mirroring gmbReportScheduler) guarantees every scheduled job runs the sync.
// Per-location failures are logged and skipped; one broken credential can't
// stall the fleet. Every Google call is logged to GoogleApiLog by googleJson.
// ============================================================================

import { Worker } from "bullmq";
import { prisma, GmbLocationStatus } from "@nexaflow/db";
import {
  getQueueConnection,
  getGmbAutoSyncQueue,
  getGmbPostPublisherQueue,
  QueueNames,
  trackWorker,
  type GmbAutoSyncJobData,
} from "../lib/queue";
import {
  syncGoogleReviewsForLocation,
  syncGoogleInsightsForLocation,
} from "./gmbGoogle.service";

const SYNC_INTERVAL_MS = Number(
  process.env.GMB_AUTO_SYNC_INTERVAL_MS ?? `${6 * 60 * 60 * 1000}`,
); // every 6 hours by default
const SYNC_JOB_NAME = "sweep";
// Job name used by the old piggyback on the gmb-post-publisher queue — removed
// on startup so a redeploy doesn't leave a stale scheduler enqueuing there.
const LEGACY_PIGGYBACK_JOB_NAME = "gmb-auto-sync";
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

let gmbAutoSyncWorker: Worker<GmbAutoSyncJobData> | null = null;

export async function startGmbAutoSyncWorker(): Promise<void> {
  if (gmbAutoSyncWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[gmb-auto-sync] database unavailable; worker not started.");
    return;
  }

  // One-time migration: drop the old scheduler that enqueued onto the shared
  // gmb-post-publisher queue, so it stops firing after this deploy.
  await getGmbPostPublisherQueue()
    .removeJobScheduler(LEGACY_PIGGYBACK_JOB_NAME)
    .catch(() => undefined);

  const q = getGmbAutoSyncQueue();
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

  gmbAutoSyncWorker = new Worker<GmbAutoSyncJobData>(
    QueueNames.GMB_AUTO_SYNC,
    async () => {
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
    console.error(`[gmb-auto-sync] job ${job?.id} failed:`, err?.message);
  });
  gmbAutoSyncWorker.on("error", (err) => {
    console.error("[gmb-auto-sync] worker error:", err.message);
  });
  trackWorker(gmbAutoSyncWorker);
}

export function stopGmbAutoSyncWorker(): void {
  if (!gmbAutoSyncWorker) return;
  void gmbAutoSyncWorker.close();
  gmbAutoSyncWorker = null;
}
