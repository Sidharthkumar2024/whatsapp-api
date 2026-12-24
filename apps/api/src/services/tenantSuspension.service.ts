import type { Prisma } from "@nexaflow/db";

/**
 * True when the platform team, not the partner, made the latest suspension.
 * Partners and automatic reactivation must leave such a suspension in place.
 */
export async function suspendedByPlatform(db: Pick<Prisma.TransactionClient, "auditLog">, tenantId: string): Promise<boolean> {
  const suspension = await db.auditLog.findFirst({
    where: {
      resourceId: tenantId,
      resource: { in: ["Tenant", "ComplianceEscalation", "PartnerCustomerStatus"] },
      OR: [{ newValues: { contains: '"status":"SUSPENDED"' } }, { newValues: { contains: '"stage":"SUSPEND"' } }],
    },
    orderBy: { createdAt: "desc" },
    select: { resource: true },
  });
  return Boolean(suspension && suspension.resource !== "PartnerCustomerStatus");
}
