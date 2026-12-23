import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, SubscriptionStatus, TenantType } from "@nexaflow/shared";
import { assertPlanChannelEnabled, intersectWhatsAppPlanLimit, parsePlanEntitlements } from "./planEntitlements.service";

async function readNumberLimit(db: Prisma.TransactionClient, tenantId: string) {
  const subscription = await db.subscription.findFirst({
    where: { tenantId, status: SubscriptionStatus.ACTIVE },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { plan: { select: { connectedNumberLimit: true, entitlements: true } } },
  });
  if (subscription) return intersectWhatsAppPlanLimit(subscription.plan.connectedNumberLimit, parsePlanEntitlements(subscription.plan.entitlements));
  // Expiry changes the billing state. Keep enforcing the last paid cap until Billing activates a replacement.
  const expired = await db.subscription.findFirst({
    where: {
      tenantId, status: SubscriptionStatus.EXPIRED, isTrial: false,
      tenant: { type: TenantType.DIRECT, parentTenantId: null }, plan: { priceInPaisa: { gt: 0 } },
    },
    orderBy: [{ currentPeriodEnd: "desc" }, { id: "desc" }],
    select: { plan: { select: { connectedNumberLimit: true, entitlements: true } } },
  });
  return intersectWhatsAppPlanLimit(expired?.plan.connectedNumberLimit, parsePlanEntitlements(expired?.plan.entitlements));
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
  const [limit, used] = await Promise.all([readNumberLimit(prisma, tenantId), getWhatsAppNumberUsage(prisma, tenantId)]);
  return { limit, used };
}

export async function getWhatsAppNumberUsage(db: Prisma.TransactionClient, tenantId: string) {
  const { numbers } = await readNumberUsage(db, tenantId);
  return numbers.size;
}

/** Must run in the same serializable transaction as the connection write. */
export async function assertWhatsAppNumberCapacity(
  tx: Prisma.TransactionClient,
  tenantId: string,
  phoneNumberId: string,
  replacesPrimary = false,
) {
  await assertPlanChannelEnabled(tenantId, "WHATSAPP", tx);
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
