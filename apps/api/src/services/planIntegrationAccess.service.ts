import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { assertPlanIntegrationAllowed } from "./planEntitlements.service";
import { getTenantFeatures } from "./features.service";
import { getConnectorCatalog } from "./integrationCatalog";

/** Recheck before connector I/O; capacity alone never shuts off an active send. */
export async function assertIntegrationDispatchAllowed(tenantId: string, provider: string, db: Prisma.TransactionClient = prisma) {
  // Dedicated payment/incoming-webhook modules keep their existing guards.
  // Callers pass the provider from a tenant-owned DB row, never request input.
  if (!getConnectorCatalog().some(connector => connector.provider === provider)) return;
  await assertPlanIntegrationAllowed(tenantId, provider, db);
  const active = await db.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!active || !(await getTenantFeatures(tenantId)).integrations) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This workspace, partner or integration access is unavailable.");
}

/** The exact saved connection must still be active at the final I/O boundary. */
export async function assertOwnedIntegrationDispatchAllowed(tenantId: string, integrationId: string, provider: string, db: Prisma.TransactionClient = prisma) {
  await assertIntegrationDispatchAllowed(tenantId, provider, db);
  if (!getConnectorCatalog().some(connector => connector.provider === provider)) return;
  const current = await db.integration.findFirst({ where: { id: integrationId, tenantId, provider: provider as never, status: { in: ["CONNECTED", "ERROR"] } }, select: { id: true } });
  if (!current) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This connection was disconnected or changed. Reconnect it before sending or syncing.");
}
