import type { Prisma } from "@nexaflow/db";

/** Take this before the tenant lock when opening a new direct offer. */
export async function lockCustomerPlanCatalog(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"customer-plan-catalog"}, 0))`;
}

export async function lockTenantPlans(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer-plan-checkout:${tenantId}`}, 0))`;
}
