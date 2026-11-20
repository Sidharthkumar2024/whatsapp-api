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
import { queueSubscriptionLifecycleEmail } from "./subscriptionLifecycle.service";

const openStates = ["CREATED", "PENDING"] as const;
const checkoutPlans = new Set<string>([PlanName.SOLO, PlanName.GROWTH, PlanName.PRO]);
const linkLifetimeMs = 60 * 60_000;
export const customerPlanCheckoutGateways = ["RAZORPAY", "SWIFTUPI"] as const;
type CheckoutGateway = typeof customerPlanCheckoutGateways[number];
const providerMinimumLifetimeMs = { RAZORPAY: 16 * 60_000, SWIFTUPI: 3 * 60_000 };
const reconciliationDelayMs = 5 * 60_000;
const statusCheckDelayMs = 5_000;
const maximumPrismaInt = 2_147_483_647;

type CheckoutTenant = { type: string; parentTenantId: string | null; status: string };
type CheckoutPlan = { id: string; name: string; priceInPaisa: number; billingCycle: string };
type CurrentPlan = { planId: string; currentPeriodEnd: Date; plan: { priceInPaisa: number } };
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

function planCheckoutTaxRate() {
  const value = process.env.CUSTOMER_PLAN_CHECKOUT_TAX_BPS?.trim();
  if (!value || !/^\d{1,5}$/.test(value) || Number(value) > 10_000) return null;
  return Number(value);
}

export async function availableCustomerPlanCheckoutGateways(tenant: CheckoutTenant): Promise<CheckoutGateway[]> {
  if (!allowsPlanCheckout(tenant) || planCheckoutTaxRate() === null) return [];
  const swiftUpi = await loadPlatformSwiftUpiCredentials();
  return customerPlanCheckoutGateways.filter(gateway => gateway === "RAZORPAY" ? canStartRazorpayCheckout() : swiftUpi !== null);
}

function periodMonths(cycle: string) {
  switch (cycle.trim().toLowerCase()) {
    case "annual":
    case "yearly":
      return 12;
    case "monthly":
      return 1;
    default:
      return null;
  }
}

function conflictingPaidPlan(current: CurrentPlan | null, planId: string, now: Date) {
  return current && current.planId !== planId && current.plan.priceInPaisa > 0 && current.currentPeriodEnd > now;
}

function planTerms(plan: CheckoutPlan, current: CurrentPlan | null, taxRate: number, now: Date) {
  const months = periodMonths(plan.billingCycle);
  if (!checkoutPlans.has(plan.name) || !months || plan.priceInPaisa <= 0 || conflictingPaidPlan(current, plan.id, now)) return null;
  const tax = Math.round(plan.priceInPaisa * taxRate / 10_000);
  const total = plan.priceInPaisa + tax;
  if (total > maximumPrismaInt) return null;
  return {
    planId: plan.id, subtotalInPaisa: plan.priceInPaisa, taxInPaisa: tax, amountInPaisa: total,
    currency: "INR", periodMonths: months,
  };
}

export function availableCustomerPlanCheckouts(
  tenant: CheckoutTenant,
  plans: CheckoutPlan[],
  current: CurrentPlan | null,
  now = new Date(),
  gateways: readonly CheckoutGateway[] = canStartRazorpayCheckout() ? ["RAZORPAY"] : [],
) {
  const taxRate = planCheckoutTaxRate();
  if (taxRate === null || !allowsPlanCheckout(tenant) || !gateways.length) return [];
  return plans.flatMap(plan => {
    const terms = planTerms(plan, current, taxRate, now);
    return terms ? [terms] : [];
  });
}

export function addPlanMonths(start: Date, months: number) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const lastDay = new Date(end);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return end;
}

export async function lockTenantPlans(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer-plan-checkout:${tenantId}`}, 0))`;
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
      const timestamp = payment.paidAtSeconds === undefined ? Number.NaN : payment.paidAtSeconds * 1000;
      const paidAt = Number.isInteger(timestamp) && timestamp >= stored.createdAt.getTime() - 1_000 &&
        timestamp <= now.getTime() ? new Date(timestamp) : now;
      let subscriptionId: string | null = null;
      if (allowsPlanCheckout(tenant) && !conflictingPaidPlan(active, stored.planId, now)) {
        const renewal = active?.planId === stored.planId && active.currentPeriodEnd > now;
        const termStart = renewal ? active.currentPeriodEnd : now;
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
            data: { status: SubscriptionStatus.CANCELLED, cancelledAt: now },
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
        await queueSubscriptionLifecycleEmail(tx, subscription, "ACTIVATED", now);
      }
      await createInvoiceForPlanCheckout(tx, { ...stored, planCheckoutId: stored.id, subscriptionId, paidAt });
      await logAudit({
        tenantId: stored.tenantId, userId: stored.createdByUserId, action: "UPDATE", resource: "CustomerPlanCheckout",
        resourceId: stored.id, newValues: { subscriptionId, paidAt, gateway: stored.gateway, amountInPaisa: stored.amountInPaisa },
      }, tx);
      return tx.customerPlanCheckout.update({
        where: { id: stored.id }, data: {
          status: subscriptionId ? "PAID" : "REVIEW", gatewayLinkId: payment.id, subscriptionId, paidAt, paymentUrl: null,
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
      description: `Nexa Flow ${current.planName}`, callbackUrl: returnUrl.toString(), expiresAt: current.expiresAt,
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
  const taxRate = planCheckoutTaxRate();
  if (taxRate === null) throw checkoutUnavailable();
  const swiftUpi = gateway === "SWIFTUPI" ? await loadPlatformSwiftUpiCredentials() : null;
  if (gateway === "RAZORPAY" && !canStartRazorpayCheckout()) throw checkoutUnavailable();
  const now = new Date();
  const checkout = await prisma.$transaction(async tx => {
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
    if (gateway === "SWIFTUPI" && !swiftUpi) throw checkoutUnavailable();
    if (existing?.status === "REVIEW") throw new ApiError(ErrorCodes.CONFLICT, 409, "Your last payment is being reviewed. Contact Support before making another purchase.");
    if (existing) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Another plan checkout is open. Finish that payment or wait for its link to expire.");
    }
    const terms = plan && planTerms(plan, current, taxRate, now);
    if (!terms || !plan) throw new ApiError(ErrorCodes.CONFLICT, 409, "This plan change is available through Support.");
    if (terms.amountInPaisa !== input.expectedAmountInPaisa) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The plan total has changed. Reload Billing and review the new amount.");
    }
    return tx.customerPlanCheckout.create({
      data: { ...terms, gateway, gatewayCredentialId: swiftUpi?.credentialId, tenantId: input.tenantId, createdByUserId: input.userId, idempotencyKey: input.idempotencyKey,
        planName: plan.displayName, expiresAt: new Date(now.getTime() + linkLifetimeMs) },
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
  const checkout = await prisma.customerPlanCheckout.findFirst({ where: { id, tenantId } });
  if (!checkout) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Plan checkout not found.");
  if (checkout.status !== "CREATED" && checkout.status !== "PENDING") return publicStatus(checkout);
  if (checkout.gateway === "RAZORPAY" && !configuredPlatformRazorpay()) return publicStatus(checkout);
  const now = new Date();
  const claim = await prisma.customerPlanCheckout.updateMany({
    where: { id, status: { in: [...openStates] }, nextCheckAt: { lte: new Date(now.getTime() + reconciliationDelayMs - statusCheckDelayMs) } },
    data: { nextCheckAt: new Date(now.getTime() + reconciliationDelayMs) },
  });
  if (!claim.count) return publicStatus(checkout);
  try {
    const result = checkout.status === "CREATED" && planCheckoutTaxRate() !== null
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
