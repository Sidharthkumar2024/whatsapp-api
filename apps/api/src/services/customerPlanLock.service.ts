import type { Prisma } from "@nexaflow/db";

export async function lockTenantPlans(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer-plan-checkout:${tenantId}`}, 0))`;
}
