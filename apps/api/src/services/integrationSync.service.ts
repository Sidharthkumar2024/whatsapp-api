import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import {
  IntegrationProvider,
  IntegrationSyncRunStatus,
  Prisma,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { dispatchAutomationEvent } from "./automationConnector.service";
import { Worker } from "bullmq";
import { getIntegrationSyncQueue, getQueueConnection, QueueNames, trackWorker } from "../lib/queue";
import { AUTOMATION_PROVIDERS } from "./automationConnector.service";
import { CRM_PROVIDERS, isCrmProvider, pullContactsFromCrm, syncAllContactsToCrm } from "./crmSync.service";
import { syncGoogleSheetContacts } from "./googleSheetsSync.service";
import {
  syncGoogleCalendarOAuth,
  syncGoogleSheetsOAuth,
} from "./googleWorkspaceSync.service";
import { getConnector } from "./integrations.service";

export type SyncDirection = "IMPORT" | "EXPORT";

async function dispatchSync(args: {
  tenantId: string;
  integration: {
    id: string;
    provider: IntegrationProvider;
    authMethod: string;
  };
  direction: SyncDirection;
  since?: Date | null;
}): Promise<Record<string, unknown>> {
  const { tenantId, integration, direction } = args;
  await assertOwnedIntegrationDispatchAllowed(tenantId, integration.id, integration.provider);
  if (integration.provider === IntegrationProvider.GOOGLE_SHEETS) {
    if (integration.authMethod === "OAUTH") {
      return syncGoogleSheetsOAuth(tenantId, integration.id, direction);
    }
    if (direction === "EXPORT") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Google Sheets export requires OAuth.");
    }
    return { ...(await syncGoogleSheetContacts(tenantId, integration.id)) };
  }
  if (integration.provider === IntegrationProvider.GOOGLE_CALENDAR) {
    if (integration.authMethod !== "OAUTH") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Google Calendar sync requires OAuth.");
    }
    return syncGoogleCalendarOAuth(tenantId, integration.id, direction);
  }
  if (isCrmProvider(integration.provider)) {
    return direction === "IMPORT"
      ? pullContactsFromCrm(tenantId, integration.id, args.since ?? null)
      : syncAllContactsToCrm(tenantId, integration.id, { since: args.since });
  }
  if ((AUTOMATION_PROVIDERS as readonly IntegrationProvider[]).includes(integration.provider)) {
    if (direction !== "EXPORT") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This connector is export-only.");
    return dispatchAutomationEvent({
      tenantId,
      integrationId: integration.id,
      event: "integration.test",
      data: { message: "Nexadly connector delivery test" },
    });
  }
  if (
    integration.provider === IntegrationProvider.SHOPIFY ||
    integration.provider === IntegrationProvider.WOOCOMMERCE ||
    integration.provider === IntegrationProvider.SHIPROCKET ||
    integration.provider === IntegrationProvider.CALENDLY
  ) {
    if (direction !== "IMPORT") {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Store outbound order creation is not enabled for this connection.");
    }
    return { mode: "WEBHOOK", message: "Inbound sync is active through the signed webhook URL." };
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This connector stores configuration only.");
}

function resultStatus(summary: Record<string, unknown>): IntegrationSyncRunStatus {
  const failed = typeof summary.failed === "number" ? summary.failed : 0;
  return failed > 0 ? IntegrationSyncRunStatus.PARTIAL : IntegrationSyncRunStatus.SUCCEEDED;
}

export async function runIntegrationSync(args: {
  tenantId: string;
  integrationId: string;
  direction: SyncDirection;
  /** Only records changed since then (automatic sync). */
  since?: Date | null;
}) {
  const integration = await prisma.integration.findFirst({
    where: { id: args.integrationId, tenantId: args.tenantId },
    select: { id: true, provider: true, authMethod: true, status: true, consecutiveFailures: true },
  });
  if (!integration) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Integration not found.");
  if (integration.status === "DISABLED") throw new ApiError(ErrorCodes.CONFLICT, 409, "Integration is disabled.");
  await assertOwnedIntegrationDispatchAllowed(args.tenantId, integration.id, integration.provider);
  const connector = getConnector(integration.provider);
  if (!connector?.supportedDirections.includes(args.direction)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${connector?.name ?? integration.provider} does not support ${args.direction.toLowerCase()}.`);
  }
  const run = await prisma.integrationSyncRun.create({
    data: {
      tenantId: args.tenantId,
      integrationId: integration.id,
      direction: args.direction,
    },
  });
  try {
    const summary = await dispatchSync({
      tenantId: args.tenantId,
      integration,
      direction: args.direction,
      since: args.since,
    });
    const status = resultStatus(summary);
    const completedAt = new Date();
    await prisma.$transaction([
      prisma.integrationSyncRun.update({
        where: { id: run.id },
        data: {
          status,
          summary: summary as Prisma.InputJsonValue,
          completedAt,
        },
      }),
      prisma.integration.update({
        where: { id: integration.id },
        data: {
          status: status === IntegrationSyncRunStatus.SUCCEEDED ? "CONNECTED" : "ERROR",
          error: status === IntegrationSyncRunStatus.SUCCEEDED ? null : "One or more records failed.",
          lastSyncedAt: completedAt,
          nextSyncAt: new Date(completedAt.getTime() + 15 * 60 * 1000),
          consecutiveFailures: status === IntegrationSyncRunStatus.SUCCEEDED ? 0 : { increment: 1 },
        },
      }),
    ]);
    return { runId: run.id, status, direction: args.direction, summary };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Connector sync failed.";
    await prisma.$transaction([
      prisma.integrationSyncRun.update({
        where: { id: run.id },
        data: { status: IntegrationSyncRunStatus.FAILED, error: message, completedAt: new Date() },
      }),
      prisma.integration.update({
        where: { id: integration.id },
        data: {
          status: "ERROR",
          error: message,
          consecutiveFailures: { increment: 1 },
          nextSyncAt: new Date(Date.now() + retryDelayMs(integration.consecutiveFailures)),
        },
      }),
    ]);
    throw error;
  }
}

/** 30 minutes, doubling after each failure, at most once a day. */
export function retryDelayMs(failures: number): number {
  return Math.min(30 * 60_000 * 2 ** Math.min(Math.max(failures, 0), 6), 24 * 60 * 60_000);
}

/**
 * Automatic CRM sync. Each due connection reads what changed in the CRM and
 * then sends what changed here. The point it continues from is the start of
 * the last good run in that direction, so nothing in between is missed.
 */
export async function sweepIntegrationSyncs(now = new Date()): Promise<number> {
  const due = await prisma.integration.findMany({
    where: {
      provider: { in: CRM_PROVIDERS }, authMethod: "OAUTH", status: { in: ["CONNECTED", "ERROR"] }, nextSyncAt: { lte: now },
      tenant: { status: "ACTIVE" },
    },
    select: { id: true, tenantId: true, syncMode: true },
    orderBy: { nextSyncAt: "asc" },
    take: 50,
  });
  for (const row of due) {
    const directions = (["IMPORT", "EXPORT"] as const).filter((d) => row.syncMode === d || row.syncMode === "BIDIRECTIONAL");
    // Moves an unusable connection out of the way even if the run is refused.
    await prisma.integration.updateMany({ where: { id: row.id, tenantId: row.tenantId }, data: { nextSyncAt: new Date(now.getTime() + 60 * 60_000) } });
    for (const direction of directions) {
      try {
        const last = await prisma.integrationSyncRun.findFirst({
          where: { tenantId: row.tenantId, integrationId: row.id, direction, status: { in: ["SUCCEEDED", "PARTIAL"] } },
          orderBy: { startedAt: "desc" }, select: { startedAt: true },
        });
        await runIntegrationSync({ tenantId: row.tenantId, integrationId: row.id, direction, since: last?.startedAt ?? null });
      } catch (error) {
        console.warn(`[integration-sync] ${row.id} ${direction.toLowerCase()}:`, error instanceof Error ? error.message.slice(0, 200) : error);
        break;
      }
    }
  }
  return due.length;
}

let worker: Worker | null = null;

export async function startIntegrationSyncWorker(): Promise<void> {
  if (worker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
    await getIntegrationSyncQueue().upsertJobScheduler("integration-sync-sweep", { every: 5 * 60_000 }, { name: "sweep", data: { kind: "sweep" } });
  } catch (err) {
    console.warn("[integration-sync] not started:", (err as Error).message);
    return;
  }
  worker = new Worker(QueueNames.INTEGRATION_SYNC, async () => { await sweepIntegrationSyncs(); }, { connection: getQueueConnection(), concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[integration-sync] job ${job?.id} failed:`, err?.message));
  trackWorker(worker);
}

export function stopIntegrationSyncWorker(): void {
  if (worker) {
    void worker.close();
    worker = null;
  }
}

export async function listIntegrationSyncRuns(
  tenantId: string,
  integrationId: string,
  take = 20,
) {
  const owned = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId },
    select: { id: true },
  });
  if (!owned) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Integration not found.");
  return prisma.integrationSyncRun.findMany({
    where: { tenantId, integrationId },
    orderBy: { startedAt: "desc" },
    take: Math.min(Math.max(take, 1), 100),
  });
}
