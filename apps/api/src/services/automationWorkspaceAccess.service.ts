import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getTenantFeatures } from "./features.service";
import { assertProductEnabled } from "./productAccess.service";

/** Fresh worker checks: request middleware cannot authorize a later automation effect. */
export async function assertAutomationWorkspaceAccess(
  tenantId: string,
  options: { retention?: boolean; dispatch?: boolean } = {},
): Promise<void> {
  const flags = await getTenantFeatures(tenantId);
  if (options.retention) {
    if (!flags.retentionEngine) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Retention access is unavailable.");
    await assertProductEnabled(tenantId, "retention");
  }
  // Retention scoring can remain available without a messaging channel. Every
  // enrollment/dispatch uses the same effective automation policy as flows.
  if (options.dispatch !== false && (!flags.flows || !flags.channelWhatsApp)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "WhatsApp automation access is unavailable.");
  }
  const workspace = await prisma.tenant.findFirst({ where: {
    id: tenantId, type: { in: ["DIRECT", "BUSINESS"] }, status: "ACTIVE",
    OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }],
  }, select: { id: true } });
  if (!workspace) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The business workspace or partner is unavailable.");
}
