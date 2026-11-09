import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, SubscriptionStatus } from "@nexaflow/shared";

async function readNumberLimit(db: Prisma.TransactionClient, tenantId: string) {
  const subscription = await db.subscription.findFirst({
    where: { tenantId, status: SubscriptionStatus.ACTIVE },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { plan: { select: { connectedNumberLimit: true } } },
  });
  return subscription?.plan.connectedNumberLimit ?? null;
}

async function readNumberUsage(db: Prisma.TransactionClient, tenantId: string) {
  const [tenant, secondary] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true } }),
    db.wabaNumber.findMany({
      where: { tenantId, isPrimary: false, status: "ACTIVE" },
      select: { phoneNumberId: true },
    }),
  ]);
  const primary = tenant?.wabaPhoneNumber ?? null;
  const numbers = new Set(secondary.map(({ phoneNumberId }) => phoneNumberId));
  if (primary) numbers.add(primary);
  return { numbers, primary };
}

export async function getWhatsAppNumberEntitlement(tenantId: string) {
  const [limit, { numbers }] = await Promise.all([readNumberLimit(prisma, tenantId), readNumberUsage(prisma, tenantId)]);
  return { limit, used: numbers.size };
}

/** Must run in the same serializable transaction as the connection write. */
export async function assertWhatsAppNumberCapacity(
  tx: Prisma.TransactionClient,
  tenantId: string,
  phoneNumberId: string,
  replacesPrimary = false,
) {
  const limit = await readNumberLimit(tx, tenantId);
  if (limit === null) return;
  const { numbers, primary } = await readNumberUsage(tx, tenantId);
  if (numbers.has(phoneNumberId) || (replacesPrimary && primary)) return;
  if (numbers.size >= limit) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      `Your plan allows ${limit} connected WhatsApp ${limit === 1 ? "number" : "numbers"}. Disconnect an unused number or contact your administrator to change your plan.`,
    );
  }
}
