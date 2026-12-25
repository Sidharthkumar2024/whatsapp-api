import { prisma, type CustomerPlanCheckout, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, PlanName, SubscriptionStatus, TenantType } from "@nexaflow/shared";
import {
  createPlatformPlanPaymentLink,
  findPlatformPaymentLink,
  getPlatformPaymentLink,
  isRazorpayConfigured,
  type RazorpayPaymentLink,
} from "../lib/razorpay";
import { checkMerchantIntent, createMerchantIntent, findSwiftUpiIntent, type MerchantResult } from "./partnerMerchantClient";
import type { MerchantCredentials } from "./partnerMerchantGateway.service";
import { loadPlatformSwiftUpiCredentials } from "./platformSwiftUpiSettings.service";
import { logAudit } from "./audit.service";
import { createInvoiceForPlanCheckout } from "./invoice.service";
import { getWebUrl } from "./platformSettings.service";
import { getCustomerPlanCheckoutTax } from "./customerPlanCheckoutTax.service";
import { canScheduleDirectDowngrade } from "./customerPlanDowngrade.service";
import { queueSubscriptionLifecycleEmail } from "./subscriptionLifecycle.service";
import { lockCustomerPlanCatalog, lockTenantPlans } from "./customerPlanLock.service";
import { selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";
import {
  addPlanMonths, customerPlanPeriodMonths, directPlanRank, matchesUpgradeFunding, readUpgradeFunding,
  unusedTermCredit, type UpgradeFunding,
} from "./customerPlanUpgrade.service";

import { LIFETIME_MONTHS } from "../lib/planPeriod";

export { addPlanMonths } from "./customerPlanUpgrade.service";
export { lockTenantPlans } from "./customerPlanLock.service";

const openStates = ["CREATED", "PENDING"] as const;
const checkoutPlans = new Set<string>([PlanName.SOLO, PlanName.GROWTH, PlanName.PRO, PlanName.PRO_PLUS]);
const linkLifetimeMs = 60 * 60_000;
export const customerPlanCheckoutGateways = ["RAZORPAY", "SWIFTUPI"] as const;
type CheckoutGateway = typeof customerPlanCheckoutGateways[number];
const providerMinimumLifetimeMs = { RAZORPAY: 16 * 60_000, SWIFTUPI: 3 * 60_000 };
const reconciliationDelayMs = 5 * 60_000;
const statusCheckDelayMs = 5_000;
const maximumPrismaInt = 2_147_483_647;
const minimumUpgradeChargeInPaisa = 100;

type CheckoutTenant = { type: string; parentTenantId: string | null; status: string };
type CheckoutPlan = { id: string; name: string; priceInPaisa: number; billingCycle: string };
type CurrentPlan = { planId: string; currentPeriodEnd: Date; plan: { priceInPaisa: number; name: string; billingCycle: string } };
type VerifiedCheckoutPayment = {
  id: string; referenceId: string; amountInPaisa: number; currency: string;
  paymentUrl: string | null; paid: boolean; closed: boolean; paidAtSeconds?: number;
};

function allowsPlanCheckout(tenant: CheckoutTenant | null) {
  return tenant?.type === TenantType.DIRECT && tenant.status === "ACTIVE" && !tenant.parentTenantId;
}

function configuredPlatformRazorpay() {
  return isRazorpayConfigured() && (process.env.NODE_ENV !== "production" || process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_"));
}

function canStartRazorpayCheckout() {
  return Boolean(configuredPlatformRazorpay() && process.env.RAZORPAY_WEBHOOK_SECRET?.trim());
}

export async function availableCustomerPlanCheckoutGateways(tenant: CheckoutTenant, taxRate: number | null): Promise<CheckoutGateway[]> {
  if (!allowsPlanCheckout(tenant) || taxRate === null) return [];
  const swiftUpi = await loadPlatformSwiftUpiCredentials();
  return customerPlanCheckoutGateways.filter(gateway => gateway === "RAZORPAY" ? canStartRazorpayCheckout() : swiftUpi !== null);
}

function conflictingPaidPlan(current: CurrentPlan | null, planId: string, now: Date) {
  return current && current.planId !== planId && current.plan.priceInPaisa > 0 && current.currentPeriodEnd > now;
}

function isHigherSameCyclePlan(plan: CheckoutPlan, current: CurrentPlan) {
  const rank = directPlanRank(plan.name);
  const currentRank = directPlanRank(current.plan.name);
  return rank !== undefined && currentRank !== undefined && rank > currentRank &&
    customerPlanPeriodMonths(plan.billingCycle) === customerPlanPeriodMonths(current.plan.billingCycle);
}

function planTerms(plan: CheckoutPlan, current: CurrentPlan | null, taxRate: number, now: Date,
  funding: UpgradeFunding | null) {
  const months = customerPlanPeriodMonths(plan.billingCycle);
  if (!checkoutPlans.has(plan.name) || !months || plan.priceInPaisa <= 0) return null;

  // A lifetime plan is paid once; there is no term to renew.
  if (months === LIFETIME_MONTHS && current?.planId === plan.id && current.currentPeriodEnd > now) return null;

  let upgradeFrom: UpgradeFunding | null = null;
  let credit = 0;
  if (current && conflictingPaidPlan(current, plan.id, now)) {
    if (!funding || !isHigherSameCyclePlan(plan, current) || funding.planId !== current.planId ||
      Date.parse(funding.periodEnd) - now.getTime() <= providerMinimumLifetimeMs.RAZORPAY) return null;
    upgradeFrom = funding;
    credit = unusedTermCredit(funding, now);
  }

  const subtotal = plan.priceInPaisa - credit;
  const tax = Math.round(subtotal * taxRate / 10_000);
  const total = subtotal + tax;
  if (subtotal <= 0 || total > maximumPrismaInt || (upgradeFrom && total < minimumUpgradeChargeInPaisa)) return null;
  const offer = {
    planId: plan.id, subtotalInPaisa: subtotal, taxInPaisa: tax, amountInPaisa: total,
    currency: "INR", periodMonths: months,
    ...(upgradeFrom ? { creditInPaisa: credit, planPriceInPaisa: plan.priceInPaisa } : {}),
  };
  return { offer, upgradeFrom };
}

export function availableCustomerPlanCheckouts(
  tenant: CheckoutTenant,
  plans: CheckoutPlan[],
  current: CurrentPlan | null,
  taxRate: number | null,
  now = new Date(),
  gateways: readonly CheckoutGateway[] = canStartRazorpayCheckout() ? ["RAZORPAY"] : [],
  funding: UpgradeFunding | null = null,
) {
  if (taxRate === null || !allowsPlanCheckout(tenant) || !gateways.length) return [];
  return plans.flatMap(plan => {
    const terms = planTerms(plan, current, taxRate, now, funding);
    return terms ? [terms.offer] : [];
  });
}

function readCurrentSubscription(tx: Prisma.TransactionClient, tenantId: string) {
  return tx.subscription.findFirst({
    where: { tenantId, status: SubscriptionStatus.ACTIVE },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    include: { plan: true },
  });
}

function publicStatus(checkout: CustomerPlanCheckout) {
  return {
    id: checkout.id, planId: checkout.planId, planName: checkout.planName, status: checkout.status, gateway: checkout.gateway,
    subtotalInPaisa: checkout.subtotalInPaisa, taxInPaisa: checkout.taxInPaisa,
    amountInPaisa: checkout.amountInPaisa, currency: checkout.currency,
    periodMonths: checkout.periodMonths, expiresAt: checkout.expiresAt,
    ...(checkout.upgradeFrom && checkout.planPriceInPaisa !== null ? {
      planPriceInPaisa: checkout.planPriceInPaisa, creditInPaisa: checkout.creditInPaisa,
    } : {}),
    paymentUrl: checkout.status === "PENDING" && checkout.expiresAt > new Date()
      ? checkout.paymentUrl : null,
  };
}

function checkoutUnavailable() {
  return new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "Plan checkout is temporarily unavailable. Please try again or request the plan from Support.");
}

function trustedRazorpayPaymentUrl(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || !["rzp.io", "pages.razorpay.com"].includes(url.hostname) ||
    url.port || url.username || url.password) throw checkoutUnavailable();
  return url.toString();
}

function normalizeRazorpayPayment(link: RazorpayPaymentLink): VerifiedCheckoutPayment {
  const paid = link.status === "paid";
  const closed = link.status === "expired" || link.status === "cancelled";
  if (!/^plink_[A-Za-z0-9]+$/.test(link.id) || !link.reference_id || (paid && link.amount_paid !== link.amount) ||
    (!paid && !closed && link.status !== "created")) throw checkoutUnavailable();
  return {
    id: link.id, referenceId: link.reference_id, amountInPaisa: link.amount, currency: link.currency,
    paid, closed, paidAtSeconds: link.updated_at,
    paymentUrl: !paid && !closed ? trustedRazorpayPaymentUrl(link.short_url) : null,
  };
}

function normalizeSwiftUpiPayment(order: MerchantResult, credentials: MerchantCredentials): VerifiedCheckoutPayment {
  if (order.live !== (credentials.mode === "live")) throw checkoutUnavailable();
  return {
    id: order.id, referenceId: order.reference, amountInPaisa: order.amountInPaisa, currency: order.currency,
    paid: order.paid, closed: order.failed, paymentUrl: order.paymentUrl,
  };
}

function assertMatchingPayment(checkout: CustomerPlanCheckout, payment: VerifiedCheckoutPayment) {
  if (payment.referenceId !== checkout.id || (checkout.gatewayLinkId && payment.id !== checkout.gatewayLinkId) ||
    payment.amountInPaisa !== checkout.amountInPaisa || payment.currency !== checkout.currency) throw checkoutUnavailable();
}

async function recordVerifiedPayment(checkout: CustomerPlanCheckout, payment: VerifiedCheckoutPayment, now: Date) {
  assertMatchingPayment(checkout, payment);
  if (payment.paid) {
    return prisma.$transaction(async tx => {
      await lockTenantPlans(tx, checkout.tenantId);
      const [stored, tenant, active] = await Promise.all([
        tx.customerPlanCheckout.findUniqueOrThrow({ where: { id: checkout.id }, include: { plan: true } }),
        tx.tenant.findUnique({ where: { id: checkout.tenantId }, select: { type: true, parentTenantId: true, status: true } }),
        readCurrentSubscription(tx, checkout.tenantId),
      ]);
      assertMatchingPayment(stored, payment);
      if (stored.status === "PAID" || stored.status === "REVIEW") return stored;
      const upgrade = stored.upgradeFrom != null;
      const verifiedAt = upgrade ? new Date() : now;
      const timestamp = payment.paidAtSeconds === undefined ? Number.NaN : payment.paidAtSeconds * 1000;
      const paidAt = Number.isInteger(timestamp) && timestamp >= stored.createdAt.getTime() - 1_000 &&
        timestamp <= verifiedAt.getTime() ? new Date(timestamp) : verifiedAt;
      const mayApply = allowsPlanCheckout(tenant) && (upgrade
        ? Boolean(active && paidAt < stored.expiresAt && isHigherSameCyclePlan(stored.plan, active) &&
            matchesUpgradeFunding(stored.upgradeFrom, await readUpgradeFunding(tx, stored.tenantId, active, verifiedAt)))
        : !conflictingPaidPlan(active, stored.planId, now));
      let subscriptionId: string | null = null;
      let paidPeriodStart: Date | null = null;
      let paidPeriodEnd: Date | null = null;
      if (mayApply) {
        const renewal = !upgrade && active?.planId === stored.planId && active.currentPeriodEnd > now;
        const termStart = renewal ? active.currentPeriodEnd : upgrade ? paidAt : now;
        const periodEnd = addPlanMonths(termStart, stored.periodMonths);
        const include = { plan: true, tenant: { select: { type: true, parentTenantId: true } } } as const;
        let subscription;
        if (renewal) {
          subscription = await tx.subscription.update({
            where: { id: active.id }, data: { currentPeriodEnd: periodEnd }, include,
          });
        } else {
          await tx.subscription.updateMany({
            where: { tenantId: stored.tenantId, status: SubscriptionStatus.ACTIVE },
            data: { status: SubscriptionStatus.CANCELLED, cancelledAt: upgrade ? paidAt : now },
          });
          subscription = await tx.subscription.create({
            data: { tenantId: stored.tenantId, planId: stored.planId, currentPeriodStart: termStart, currentPeriodEnd: periodEnd }, include,
          });
        }
        await tx.tenant.update({
          where: { id: stored.tenantId }, data: {
            contactLimit: stored.plan.contactLimit, agentLimit: stored.plan.agentLimit,
            campaignLimit: stored.plan.campaignLimit, aiCreditsPerMonth: stored.plan.aiCreditsPerMonth,
          },
        });
        subscriptionId = subscription.id;
        paidPeriodStart = termStart;
        paidPeriodEnd = periodEnd;
        await tx.customerPlanDowngrade.deleteMany({ where: { tenantId: stored.tenantId } });
        await queueSubscriptionLifecycleEmail(tx, subscription, "ACTIVATED", now);
      }
      await createInvoiceForPlanCheckout(tx, { ...stored, planCheckoutId: stored.id, subscriptionId, paidAt });
      await logAudit({
        tenantId: stored.tenantId, userId: stored.createdByUserId, action: "UPDATE", resource: "CustomerPlanCheckout",
        resourceId: stored.id, newValues: { subscriptionId, paidAt, gateway: stored.gateway,
          amountInPaisa: stored.amountInPaisa, creditInPaisa: stored.creditInPaisa, upgradeFrom: stored.upgradeFrom },
      }, tx);
      return tx.customerPlanCheckout.update({
        where: { id: stored.id }, data: {
          status: subscriptionId ? "PAID" : "REVIEW", gatewayLinkId: payment.id, subscriptionId, paidAt,
          paidPeriodStart, paidPeriodEnd, paymentUrl: null,
        },
      });
    });
  }
  const paymentUrl = payment.closed ? null : payment.paymentUrl ?? checkout.paymentUrl;
  if (!payment.closed && !paymentUrl) throw checkoutUnavailable();
  await prisma.customerPlanCheckout.updateMany({
    where: {
      id: checkout.id, status: { in: [...openStates] },
      OR: [{ gatewayLinkId: null }, { gatewayLinkId: payment.id }],
    },
    data: {
      status: payment.closed ? "EXPIRED" : "PENDING", gatewayLinkId: payment.id, paymentUrl,
      nextCheckAt: new Date(now.getTime() + reconciliationDelayMs),
    },
  });
  const stored = await prisma.customerPlanCheckout.findUniqueOrThrow({ where: { id: checkout.id } });
  assertMatchingPayment(stored, payment);
  return stored;
}

async function lookupPlanPayment(checkout: CustomerPlanCheckout, orderId: string | null) {
  if (checkout.gateway === "SWIFTUPI") {
    if (!checkout.gatewayCredentialId) throw checkoutUnavailable();
    const credentials = await loadPlatformSwiftUpiCredentials({ credentialId: checkout.gatewayCredentialId });
    if (!credentials) throw checkoutUnavailable();
    const order = orderId
      ? await checkMerchantIntent(credentials.value, orderId)
      : await findSwiftUpiIntent(credentials.value, checkout.id);
    return order ? normalizeSwiftUpiPayment(order, credentials.value) : null;
  }
  const link = orderId ? await getPlatformPaymentLink(orderId) : await findPlatformPaymentLink(checkout.id);
  return link ? normalizeRazorpayPayment(link) : null;
}

async function reconcilePlanCheckout(checkout: CustomerPlanCheckout, now: Date) {
  const payment = await lookupPlanPayment(checkout, checkout.gatewayLinkId);
  if (payment) return recordVerifiedPayment(checkout, payment, now);
  if (checkout.expiresAt <= now) {
    await prisma.customerPlanCheckout.updateMany({
      where: { id: checkout.id, status: "CREATED", gatewayLinkId: null }, data: { status: "EXPIRED" },
    });
  }
  return prisma.customerPlanCheckout.findUniqueOrThrow({ where: { id: checkout.id } });
}

async function openPlanCheckoutLink(checkout: CustomerPlanCheckout, now: Date) {
  const current = await reconcilePlanCheckout(checkout, now);
  if (current.status !== "CREATED" ||
    current.expiresAt.getTime() - now.getTime() < providerMinimumLifetimeMs[current.gateway]) return current;
  const returnUrl = new URL("/dashboard/billing", await getWebUrl());
  if (process.env.NODE_ENV === "production" && returnUrl.protocol !== "https:") throw checkoutUnavailable();
  returnUrl.searchParams.set("checkout", current.id);
  if (current.gateway === "SWIFTUPI") {
    const credentials = await loadPlatformSwiftUpiCredentials();
    if (!credentials || credentials.credentialId !== current.gatewayCredentialId) throw checkoutUnavailable();
    let order: MerchantResult;
    try {
      order = await createMerchantIntent(credentials.value, {
        id: current.id, amountInPaisa: current.amountInPaisa, currency: current.currency,
        returnUrl: returnUrl.toString(), expiresAt: current.expiresAt,
      });
    } catch (error) {
      const recovered = await findSwiftUpiIntent(credentials.value, current.id);
      if (!recovered) throw error;
      order = recovered;
    }
    return recordVerifiedPayment(current, normalizeSwiftUpiPayment(order, credentials.value), now);
  }
  if (!canStartRazorpayCheckout()) throw checkoutUnavailable();
  let link: RazorpayPaymentLink;
  try {
    link = await createPlatformPlanPaymentLink({
      referenceId: current.id, amount: current.amountInPaisa, currency: current.currency,
      description: `Nexadly ${current.planName}`, callbackUrl: returnUrl.toString(), expiresAt: current.expiresAt,
    });
  } catch (error) {
    // A unique provider reference lets retries recover when a response was lost.
    const recovered = await findPlatformPaymentLink(current.id);
    if (!recovered) throw error;
    link = recovered;
  }
  return recordVerifiedPayment(current, normalizeRazorpayPayment(link), now);
}

export async function beginCustomerPlanCheckout(input: {
  tenantId: string; userId: string; planId: string; expectedAmountInPaisa: number; idempotencyKey: string;
  gateway?: CheckoutGateway;
}) {
  const gateway = input.gateway ?? "RAZORPAY";
  const swiftUpi = gateway === "SWIFTUPI" ? await loadPlatformSwiftUpiCredentials() : null;
  if (gateway === "RAZORPAY" && !canStartRazorpayCheckout()) throw checkoutUnavailable();
  const now = new Date();
  const checkout = await prisma.$transaction(async tx => {
    await lockCustomerPlanCatalog(tx);
    await lockTenantPlans(tx, input.tenantId);
    const [tenant, plan, current, existing, prior] = await Promise.all([
      tx.tenant.findUnique({ where: { id: input.tenantId }, select: { type: true, parentTenantId: true, status: true } }),
      tx.plan.findUnique({ where: { id: input.planId } }),
      readCurrentSubscription(tx, input.tenantId),
      tx.customerPlanCheckout.findFirst({
        where: { tenantId: input.tenantId, status: { in: [...openStates, "REVIEW"] } }, orderBy: { createdAt: "desc" },
      }),
      tx.customerPlanCheckout.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey } },
      }),
    ]);
    if (!allowsPlanCheckout(tenant)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This workspace uses a managed billing arrangement.");
    if (prior) {
      if (prior.planId !== input.planId || prior.amountInPaisa !== input.expectedAmountInPaisa || prior.gateway !== gateway) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "This checkout key already belongs to a different offer.");
      }
      return prior;
    }
    const publishedPlans = selectCurrentCustomerCatalogPlans(await tx.plan.findMany({
      select: { id: true, name: true, billingCycle: true },
    }));
    if (!publishedPlans.some(candidate => candidate.id === input.planId)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The plan catalog changed. Reload Billing and review the current offer.");
    }
    if (gateway === "SWIFTUPI" && !swiftUpi) throw checkoutUnavailable();
    if (existing?.status === "REVIEW") throw new ApiError(ErrorCodes.CONFLICT, 409, "Your last payment is being reviewed. Contact Support before making another purchase.");
    if (existing) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Another plan checkout is open. Finish that payment or wait for its link to expire.");
    }
    if (current && !current.isTrial && current.planId === input.planId && current.currentPeriodEnd > now) {
      const scheduled = await tx.customerPlanDowngrade.findFirst({ where: {
        tenantId: input.tenantId, subscriptionId: current.id, sourcePlanId: current.planId,
        effectiveAt: current.currentPeriodEnd,
      }, select: { targetPlanId: true } });
      const target = scheduled && await tx.plan.findUnique({ where: { id: scheduled.targetPlanId },
        select: { name: true, priceInPaisa: true, billingCycle: true } });
      if (target && canScheduleDirectDowngrade(current.plan, target)) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Cancel the scheduled downgrade before renewing your current plan early.");
      }
    }
    const { taxBps: taxRate } = await getCustomerPlanCheckoutTax(tx);
    if (taxRate === null) throw checkoutUnavailable();
    const funding = plan && conflictingPaidPlan(current, plan.id, now)
      ? await readUpgradeFunding(tx, input.tenantId, current, now) : null;
    const terms = plan && planTerms(plan, current, taxRate, now, funding);
    if (!terms || !plan) throw new ApiError(ErrorCodes.CONFLICT, 409, "This plan change is available through Support.");
    if (terms.offer.amountInPaisa !== input.expectedAmountInPaisa) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The plan total has changed. Reload Billing and review the new amount.");
    }
    return tx.customerPlanCheckout.create({
      data: { ...terms.offer, gateway, gatewayCredentialId: swiftUpi?.credentialId, tenantId: input.tenantId,
        createdByUserId: input.userId, idempotencyKey: input.idempotencyKey, planName: plan.displayName,
        ...(terms.upgradeFrom ? { upgradeFrom: terms.upgradeFrom } : {}),
        expiresAt: new Date(terms.upgradeFrom
          ? Math.min(now.getTime() + linkLifetimeMs, Date.parse(terms.upgradeFrom.periodEnd))
          : now.getTime() + linkLifetimeMs) },
    });
  });

  if (!openStates.some(status => status === checkout.status)) return publicStatus(checkout);

  try {
    return publicStatus(await openPlanCheckoutLink(checkout, now));
  } catch {
    throw checkoutUnavailable();
  }
}

export async function getOpenCustomerPlanCheckout(tenantId: string) {
  const checkout = await prisma.customerPlanCheckout.findFirst({
    where: { tenantId, status: { in: [...openStates, "REVIEW"] } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return checkout ? publicStatus(checkout) : null;
}

export async function getCustomerPlanCheckout(tenantId: string, id: string) {
  const checkout = await prisma.customerPlanCheckout.findFirst({
    where: { id, tenantId },
    include: { tenant: { select: { type: true, parentTenantId: true, status: true } } },
  });
  if (!checkout) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan checkout not found.");
  // The worker still reconciles old payments after a workspace switches to
  // managed billing. This status endpoint can no longer open or expose a link.
  if (!allowsPlanCheckout(checkout.tenant)) return { ...publicStatus(checkout), paymentUrl: null };
  if (checkout.status !== "CREATED" && checkout.status !== "PENDING") return publicStatus(checkout);
  if (checkout.gateway === "RAZORPAY" && !configuredPlatformRazorpay()) return publicStatus(checkout);
  const now = new Date();
  const claim = await prisma.customerPlanCheckout.updateMany({
    where: { id, status: { in: [...openStates] }, nextCheckAt: { lte: new Date(now.getTime() + reconciliationDelayMs - statusCheckDelayMs) } },
    data: { nextCheckAt: new Date(now.getTime() + reconciliationDelayMs) },
  });
  if (!claim.count) return publicStatus(checkout);
  try {
    const result = checkout.status === "CREATED"
      ? await openPlanCheckoutLink(checkout, now)
      : await reconcilePlanCheckout(checkout, now);
    return publicStatus(result);
  } catch {
    return publicStatus(checkout);
  }
}

export async function handlePaidCustomerPlanLink(referenceId: string, linkId: string) {
  if (!/^c[a-z0-9]{24}$/.test(referenceId) || !/^plink_[A-Za-z0-9]+$/.test(linkId)) return false;
  return handlePaidPlanCheckout("RAZORPAY", referenceId, linkId);
}

export async function handlePaidCustomerPlanSwiftUpiOrder(referenceId: string, orderId: string, credentialId: string) {
  if (!/^c[a-z0-9]{24}$/.test(referenceId) || !/^[\w-]{1,64}$/.test(orderId)) return false;
  return handlePaidPlanCheckout("SWIFTUPI", referenceId, orderId, credentialId);
}

async function handlePaidPlanCheckout(gateway: CheckoutGateway, referenceId: string, orderId: string, credentialId?: string) {
  const checkout = await prisma.customerPlanCheckout.findUnique({ where: { id: referenceId } });
  if (!checkout || checkout.gateway !== gateway ||
    (gateway === "SWIFTUPI" && (!credentialId || checkout.gatewayCredentialId !== credentialId))) return false;
  if ((gateway === "RAZORPAY" && !configuredPlatformRazorpay()) ||
    (checkout.gatewayLinkId && checkout.gatewayLinkId !== orderId)) throw checkoutUnavailable();
  if (checkout.status !== "PAID" && checkout.status !== "REVIEW") {
    const payment = await lookupPlanPayment(checkout, orderId);
    if (!payment || payment.id !== orderId || (gateway === "SWIFTUPI" && !payment.paid)) throw checkoutUnavailable();
    await recordVerifiedPayment(checkout, payment, new Date());
  }
  return true;
}

export async function reconcileOpenPlanCheckouts(now = new Date()) {
  const gateways = customerPlanCheckoutGateways.filter(gateway => gateway === "SWIFTUPI" || configuredPlatformRazorpay());
  const due = { gateway: { in: gateways }, status: { in: [...openStates] }, nextCheckAt: { lte: now } };
  const candidates = await prisma.customerPlanCheckout.findMany({ where: due, orderBy: { nextCheckAt: "asc" }, take: 25 });
  await Promise.all(candidates.map(async checkout => {
    const claim = await prisma.customerPlanCheckout.updateMany({
      where: { id: checkout.id, ...due }, data: { nextCheckAt: new Date(now.getTime() + reconciliationDelayMs) },
    });
    if (!claim.count) return;
    try {
      await reconcilePlanCheckout(checkout, now);
    } catch (error) {
      console.warn("[customer-plan-checkout] verification will retry", checkout.id, error instanceof Error ? error.name : "UnknownError");
    }
  }));
}
