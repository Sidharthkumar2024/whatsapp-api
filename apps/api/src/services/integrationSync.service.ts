import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import {
  IntegrationProvider,
  IntegrationSyncRunStatus,
  Prisma,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { dispatchAutomationEvent } from "./automationConnector.service";
import { pullContactsFromCrm, syncAllContactsToCrm } from "./crmSync.service";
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
  if (
    integration.provider === IntegrationProvider.HUBSPOT ||
    integration.provider === IntegrationProvider.ZOHO_CRM
  ) {
    return direction === "IMPORT"
      ? pullContactsFromCrm(tenantId, integration.id)
      : syncAllContactsToCrm(tenantId, integration.id);
  }
  if (
    integration.provider === IntegrationProvider.ZAPIER ||
    integration.provider === IntegrationProvider.MAKE ||
    integration.provider === IntegrationProvider.N8N ||
    integration.provider === IntegrationProvider.CUSTOM_WEBHOOK
  ) {
    if (direction !== "EXPORT") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This connector is export-only.");
    return dispatchAutomationEvent({
      tenantId,
      integrationId: integration.id,
      event: "integration.test",
      data: { message: "NexaFlow connector delivery test" },
    });
  }
  if (
    integration.provider === IntegrationProvider.SHOPIFY ||
    integration.provider === IntegrationProvider.WOOCOMMERCE ||
    integration.provider === IntegrationProvider.SHIPROCKET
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
}) {
  const integration = await prisma.integration.findFirst({
    where: { id: args.integrationId, tenantId: args.tenantId },
    select: { id: true, provider: true, authMethod: true, status: true },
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
          nextSyncAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      }),
    ]);
    throw error;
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
