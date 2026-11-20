import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { invalidateAuthContext } from "../lib/redis";
import { logAudit } from "./audit.service";
import { lockTenantPlans } from "./customerPlanCheckout.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";

type Tx = Prisma.TransactionClient;

function paidSubscription(now: Date) {
  return { status: "ACTIVE" as const, isTrial: false, currentPeriodEnd: { gt: now } };
}

async function systemActor(tx: Tx) {
  const user = await tx.user.findFirst({ where: { role: "SUPER_ADMIN", status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return user?.id;
}

export async function invalidatePartnerCustomerAuth(customerTenantId: string) {
  const users = await prisma.user.findMany({ where: { tenantId: customerTenantId }, select: { id: true } });
  await Promise.all(users.map(user => invalidateAuthContext(user.id)));
}

/** Called only after the funded subscription and charge have been written in this transaction. */
export async function restorePaidPartnerCustomer(tx: Tx, partnerTenantId: string, customerTenantId: string, actorUserId: string | undefined, now: Date) {
  const customer = await tx.tenant.findFirst({
    where: { id: customerTenantId, parentTenantId: partnerTenantId, type: "BUSINESS" },
    select: { status: true, partnerActivationDueAt: true, partnerActivationSuspendedAt: true, complianceEscalation: { select: { stage: true } } },
  });
  if (!customer || (!customer.partnerActivationDueAt && !customer.partnerActivationSuspendedAt)) return false;
  const paid = await tx.subscription.findFirst({ where: { tenantId: customerTenantId, ...paidSubscription(now) }, select: { id: true } });
  if (!paid) return false;
  const actor = actorUserId ?? await systemActor(tx);
  if (!actor) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "An audit actor is required to restore this account.");
  const restore = customer.status === "SUSPENDED" && customer.partnerActivationSuspendedAt !== null && customer.complianceEscalation?.stage !== "SUSPEND";
  const changed = await tx.tenant.updateMany({
    where: { id: customerTenantId, parentTenantId: partnerTenantId, type: "BUSINESS", status: customer.status, partnerActivationSuspendedAt: customer.partnerActivationSuspendedAt },
    data: { ...(restore ? { status: "ACTIVE" as const } : {}), partnerActivationDueAt: null, partnerActivationSuspendedAt: null },
  });
  if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Customer status changed during activation. Retry reconciliation.");
  await logAudit({ tenantId: customerTenantId, userId: actor, action: "UPDATE", resource: "PartnerCustomerActivation", resourceId: customerTenantId,
    oldValues: { status: customer.status, dueAt: customer.partnerActivationDueAt },
    newValues: { status: restore ? "ACTIVE" : customer.status, source: "funded_account_activation", partnerTenantId, subscriptionId: paid.id } }, tx);
  return restore;
}

const dueCustomers = (now: Date): Prisma.TenantWhereInput => ({
  type: "BUSINESS", status: "ACTIVE", partnerActivationDueAt: { lte: now }, demoTenant: { is: null },
  subscriptions: { none: paidSubscription(now) },
  parentTenant: { is: { type: "WHITE_LABEL", partnerTier: { is: { unpaidActivationEnabled: true } } } },
});

async function suspendOneUnpaidCustomer(customerTenantId: string, partnerTenantId: string, now: Date) {
  return partnerCommerceTransaction(async tx => {
    await lockTenantPlans(tx, customerTenantId);
    const customer = await tx.tenant.findFirst({
      where: { ...dueCustomers(now), id: customerTenantId, parentTenantId: partnerTenantId },
      select: { id: true, partnerActivationDueAt: true },
    });
    if (!customer) return false;
    const paid = await tx.subscription.findFirst({ where: { tenantId: customerTenantId, ...paidSubscription(now) }, select: { id: true } });
    if (paid) return false;
    const actor = await systemActor(tx);
    if (!actor) return false; // No unaudited status mutation before platform initialization.
    const changed = await tx.tenant.updateMany({
      where: { ...dueCustomers(now), id: customerTenantId, parentTenantId: partnerTenantId, partnerActivationDueAt: customer.partnerActivationDueAt },
      data: { status: "SUSPENDED", partnerActivationSuspendedAt: now },
    });
    if (!changed.count) return false;
    await logAudit({ tenantId: customerTenantId, userId: actor, action: "UPDATE", resource: "PartnerCustomerActivation", resourceId: customerTenantId,
      oldValues: { status: "ACTIVE", dueAt: customer.partnerActivationDueAt },
      newValues: { status: "SUSPENDED", source: "unpaid_activation_worker", partnerTenantId } }, tx);
    return true;
  });
}

/** Bounded, opt-in scan; paid, manual-suspended, demo, direct and legacy accounts are left alone. */
export async function suspendUnpaidPartnerCustomers(now = new Date()) {
  const candidates = await prisma.tenant.findMany({ where: dueCustomers(now), orderBy: [{ partnerActivationDueAt: "asc" }, { id: "asc" }], take: 100,
    select: { id: true, parentTenantId: true } });
  let suspended = 0;
  for (const customer of candidates) {
    if (!customer.parentTenantId) continue;
    if (await suspendOneUnpaidCustomer(customer.id, customer.parentTenantId, now)) {
      suspended += 1;
      await invalidatePartnerCustomerAuth(customer.id);
    }
  }
  return suspended;
}
