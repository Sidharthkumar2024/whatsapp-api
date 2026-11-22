import { prisma, type PartnerRetailCheckout, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getSplitWebOrigins } from "../lib/webOrigins";
import { resolveCustomerPlanCatalog, resolvePartnerRetailOfferForCustomer } from "./partnerRetailPricing.service";
import { listMerchantGateways, loadMerchantCredentials, merchantWholesaleAutopayAllowed, type MerchantCredentials } from "./partnerMerchantGateway.service";
import { checkMerchantIntent, createMerchantIntent, findSwiftUpiIntent, type MerchantResult } from "./partnerMerchantClient";
import { lockTenantPlans } from "./customerPlanCheckout.service";
import { activateCustomerAccountInTransaction, renewCustomerAccountInTransaction } from "./partnerProgram.service";
import { createInvoiceForPartnerRetailCheckout } from "./invoice.service";
import { logAudit } from "./audit.service";
import { getWebUrl } from "./platformSettings.service";
import { normalizeDomain } from "./domain.service";
import { invalidatePartnerCustomerAuth } from "./partnerAccountLifecycle.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";
import { lockPartnerAccountEntitlements } from "./partnerAccountBundles.service";

export const partnerRetailCheckoutEnabled = () => process.env.PARTNER_RETAIL_CHECKOUT_ENABLED === "true";
const failure = (message: string) => new ApiError(ErrorCodes.CONFLICT, 409, message);

export function assertMerchantPaymentMatches(row: Pick<PartnerRetailCheckout, "id" | "gatewayOrderId" | "amountInPaisa" | "currency">, result: MerchantResult, value: MerchantCredentials) {
  if (result.reference !== row.id || (row.gatewayOrderId && result.id !== row.gatewayOrderId) || result.amountInPaisa !== row.amountInPaisa || result.currency !== row.currency || result.live !== (value.mode === "live") || process.env.NODE_ENV === "production" && !result.live) {
    throw failure("The merchant payment does not match this checkout. Contact your provider before paying again.");
  }
}

function publicCheckout(row: PartnerRetailCheckout) {
  return { id: row.id, planId: row.planId, planDisplayName: row.planDisplayName, gateway: row.gateway, status: row.status,
    subtotalInPaisa: row.subtotalInPaisa, taxInPaisa: row.taxInPaisa, amountInPaisa: row.amountInPaisa,
    currency: row.currency, expiresAt: row.expiresAt, paidAt: row.paidAt, createdAt: row.createdAt,
    paymentUrl: row.status === "PENDING" && row.expiresAt > new Date() ? row.paymentUrl : null,
  };
}

export async function getPartnerRetailCheckoutCatalog(tenantId: string) {
  const catalog = await resolveCustomerPlanCatalog(tenantId);
  if (catalog.source !== "PARTNER" || !catalog.partnerTenantId) throw failure("Your workspace uses direct customer billing.");
  // Resellers' standard catalog is a price reference. Checkout requires a
  // published merchant offer and existing payment history stays accessible.
  const retailPlans = catalog.plans.filter(plan => plan.retailPriceId !== null);
  const [gateways, current, checkouts] = await Promise.all([
    retailPlans.length ? listMerchantGateways(catalog.partnerTenantId) : [],
    retailPlans.length ? currentSubscription(prisma, tenantId) : null,
    prisma.partnerRetailCheckout.findMany({ where: { tenantId, partnerTenantId: catalog.partnerTenantId }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const plans = retailPlans.map(plan => ({ ...plan, checkoutAvailable: plan.priceInPaisa > 0 && !!current && current.planId === plan.id && ["annual", "yearly"].includes(plan.billingCycle.toLowerCase()) &&
    (current.isTrial || current.status !== "ACTIVE" || current.currentPeriodEnd.getTime() - Date.now() <= 30 * 86_400_000) }));
  return { enabled: catalog.partnerCatalogMode !== "RESELLER" && partnerRetailCheckoutEnabled(), plans,
    gateways: gateways.filter(row => row.enabled && (process.env.NODE_ENV !== "production" || row.mode === "live")), checkouts: checkouts.map(publicCheckout) };
}

async function currentSubscription(tx: Prisma.TransactionClient, tenantId: string) {
  return tx.subscription.findFirst({ where: { tenantId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
}

async function fulfilCapturedCheckout(id: string, tenantId: string) {
  try {
    let reactivated = false;
    const fulfilled = await partnerCommerceTransaction(async tx => {
      await lockTenantPlans(tx, tenantId);
      const row = await tx.partnerRetailCheckout.findFirst({ where: { id, tenantId } });
      if (!row || !row.paidAt || row.status !== "REVIEW") return row;
      await lockPartnerAccountEntitlements(tx, row.partnerTenantId);
      await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id" IN (${tenantId}, ${row.partnerTenantId}) ORDER BY "id" FOR SHARE`;
      const tenant = await tx.tenant.findFirst({ where: { id: tenantId, parentTenantId: row.partnerTenantId, type: "BUSINESS", OR: [{ status: "ACTIVE" }, { status: "SUSPENDED", partnerActivationSuspendedAt: { not: null } }] }, select: { id: true } });
      const partner = await tx.tenant.findFirst({ where: { id: row.partnerTenantId, type: "WHITE_LABEL", status: "ACTIVE" }, select: { id: true } });
      const current = await currentSubscription(tx, tenantId);
      if (!tenant || !partner || !current || current.planId !== row.planId) return row;
      const now = new Date();
      const { value } = await loadMerchantCredentials(row.partnerTenantId, row.credentialId);
      const currentAuthorization = await merchantWholesaleAutopayAllowed(row.partnerTenantId, value.gateway, tx);
      const options = { allowWalletCharge: value.autoChargeWholesale && currentAuthorization };
      const result = current.status === "ACTIVE" && !current.isTrial
        ? await renewCustomerAccountInTransaction(tx, row.partnerTenantId, tenantId, row.createdByUserId, now, options)
        : await activateCustomerAccountInTransaction(tx, row.partnerTenantId, tenantId, row.createdByUserId, now, options);
      reactivated = result.reactivated;
      await logAudit({ tenantId, userId: row.createdByUserId, action: "UPDATE", resource: "PartnerRetailCheckout", resourceId: row.id,
        newValues: { status: "PAID", subscriptionId: result.subscription.id, wholesaleChargeId: result.charge.id } }, tx);
      return tx.partnerRetailCheckout.update({ where: { id: row.id }, data: { status: "PAID", subscriptionId: result.subscription.id } });
    });
    if (reactivated) await invalidatePartnerCustomerAuth(tenantId);
    return fulfilled;
  } catch (error) {
    // A captured retail payment remains recorded even when the partner needs
    // to fund its wholesale wallet. Retrying reuses the captured payment.
    if (error instanceof ApiError || (error && typeof error === "object" && "code" in error && error.code === "P2034")) {
      return prisma.partnerRetailCheckout.findFirst({ where: { id, tenantId } });
    }
    throw error;
  }
}

async function recordResult(row: PartnerRetailCheckout, result: MerchantResult, value: MerchantCredentials) {
  assertMerchantPaymentMatches(row, result, value);
  if (result.paid) {
    const captured = await partnerCommerceTransaction(async tx => {
      await lockTenantPlans(tx, row.tenantId);
      const stored = await tx.partnerRetailCheckout.findFirstOrThrow({ where: { id: row.id, tenantId: row.tenantId, partnerTenantId: row.partnerTenantId } });
      if (stored.status === "PAID" || stored.paidAt) return stored;
      assertMerchantPaymentMatches(stored, result, value);
      const paidAt = new Date();
      await createInvoiceForPartnerRetailCheckout(tx, { ...stored, paidAt, issuerName: value.issuerName });
      await logAudit({ tenantId: stored.tenantId, userId: stored.createdByUserId, action: "UPDATE", resource: "PartnerRetailCheckout", resourceId: stored.id,
        newValues: { status: "REVIEW", gatewayOrderId: result.id, amountInPaisa: stored.amountInPaisa, partnerTenantId: stored.partnerTenantId, paidAt } }, tx);
      return tx.partnerRetailCheckout.update({ where: { id: stored.id }, data: { status: "REVIEW", gatewayOrderId: result.id, paidAt, paymentUrl: null } });
    });
    return (await fulfilCapturedCheckout(captured.id, captured.tenantId)) ?? captured;
  }
  return partnerCommerceTransaction(async tx => {
    await lockTenantPlans(tx, row.tenantId);
    const stored = await tx.partnerRetailCheckout.findFirstOrThrow({ where: { id: row.id, tenantId: row.tenantId } });
    assertMerchantPaymentMatches(stored, result, value);
    if (stored.paidAt || stored.status === "PAID") return stored;
    return tx.partnerRetailCheckout.update({ where: { id: stored.id }, data: { gatewayOrderId: result.id, status: result.failed ? "FAILED" : "PENDING", paymentUrl: result.failed ? null : result.paymentUrl } });
  });
}

async function checkoutReturnUrl(row: Pick<PartnerRetailCheckout, "id" | "tenantId" | "partnerTenantId">) {
  const partner = { type: "WHITE_LABEL", status: "ACTIVE", domainAsleepSince: null } as const;
  const customer = { id: row.tenantId, type: "BUSINESS", status: "ACTIVE" } as const;
  const domains = await prisma.domain.findMany({
    where: {
      portalType: "CUSTOMER", status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE",
      OR: [
        { tenantId: row.tenantId, partnerTenantId: row.partnerTenantId,
          tenant: { ...customer, parentTenantId: row.partnerTenantId, parentTenant: partner } },
        { tenantId: row.partnerTenantId, tenant: { ...partner, resellChildren: { some: customer } } },
      ],
    },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { tenantId: true, domain: true },
  });

  // Prefer the customer's domain even if the partner has another primary
  // domain. The route and checkout reference never come from the browser.
  const usable = domains.filter(({ domain }) => {
    try { return normalizeDomain(domain) === domain; } catch { return false; }
  });
  const portal = usable.find(domain => domain.tenantId === row.tenantId) ?? usable[0];
  const base = portal ? `https://${portal.domain}` : getSplitWebOrigins()?.whatsapp ?? await getWebUrl();
  const target = new URL("/billing/partner-payments", base);
  if (target.username || target.password ||
    (target.protocol !== "https:" && (process.env.NODE_ENV === "production" || target.protocol !== "http:"))) {
    throw failure("The payment return portal is unavailable. Contact your provider before paying.");
  }
  target.searchParams.set("checkout", row.id);
  return target.toString();
}

async function openOrRecoverCheckout(row: PartnerRetailCheckout) {
  const { value, active } = await loadMerchantCredentials(row.partnerTenantId, row.credentialId);
  const swiftUpi = value.gateway === "SWIFTUPI";
  if (swiftUpi) {
    // An earlier request may have opened an order without saving the
    // provider ID. Recover it using the immutable merchant and reference.
    const recovered = await findSwiftUpiIntent(value, row.id);
    if (recovered) return recordResult(row, recovered, value);
  }

  const minimumLifetimeMs = swiftUpi ? 2 * 60_000 : 0;
  if (row.expiresAt.getTime() <= Date.now() + minimumLifetimeMs) {
    throw failure("This payment request has expired. Ask your provider to reconcile it before paying again.");
  }
  if (!active || !value.enabled || !partnerRetailCheckoutEnabled() || (process.env.NODE_ENV === "production" && value.mode !== "live")) {
    throw failure("This merchant gateway changed or payments are off. Ask your provider to reconcile the existing request.");
  }

  const returnUrl = await checkoutReturnUrl(row);
  let result;
  try {
    result = await createMerchantIntent(value, {
      id: row.id, amountInPaisa: row.amountInPaisa, currency: row.currency, expiresAt: row.expiresAt, returnUrl,
    });
  } catch (error) {
    const recovered = swiftUpi ? await findSwiftUpiIntent(value, row.id) : null;
    if (!recovered) throw error;
    result = recovered;
  }
  return recordResult(row, result, value);
}

export async function beginPartnerRetailCheckout(input: { tenantId: string; userId: string; planId: string; credentialId: string; expectedAmountInPaisa: number; idempotencyKey: string }) {
  if (!partnerRetailCheckoutEnabled()) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your provider is preparing online payment. Contact them to activate your plan.");
  const row = await partnerCommerceTransaction(async tx => {
    await lockTenantPlans(tx, input.tenantId);
    const previous = await tx.partnerRetailCheckout.findUnique({ where: { tenantId_idempotencyKey: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey } } });
    if (previous) {
      if (previous.planId !== input.planId || previous.credentialId !== input.credentialId || previous.amountInPaisa !== input.expectedAmountInPaisa) throw failure("This payment request was already used with different details.");
      return previous;
    }
    const offer = await resolvePartnerRetailOfferForCustomer(input.tenantId, input.planId, tx);
    const current = await currentSubscription(tx, input.tenantId);
    if (!current || current.planId !== input.planId || !["annual", "yearly"].includes(offer.billingCycle.toLowerCase())) throw failure("Contact your provider to select this plan before paying. Online payment currently supports the current annual plan.");
    if (!current.isTrial && current.status === "ACTIVE" && current.currentPeriodEnd.getTime() - Date.now() > 30 * 86_400_000) throw failure("Your plan is paid. Renewal opens during its final 30 days.");
    const open = await tx.partnerRetailCheckout.findFirst({ where: { tenantId: input.tenantId, status: { in: ["CREATED", "PENDING", "REVIEW"] } } });
    if (open) throw failure("Check the existing payment before creating another one.");
    const credentials = await loadMerchantCredentials(offer.partnerTenantId, input.credentialId, tx);
    const value = credentials.value;
    if (!credentials.active || !value.enabled || (process.env.NODE_ENV === "production" && value.mode !== "live")) throw failure("This merchant gateway is unavailable.");
    const tax = Math.round(offer.priceInPaisa * value.taxBps / 10_000);
    const amount = offer.priceInPaisa + tax;
    if (offer.priceInPaisa <= 0 || amount > 2_147_483_647 || amount !== input.expectedAmountInPaisa) throw failure("The price changed. Reload your provider's payment options.");
    const saved = await tx.partnerRetailCheckout.create({ data: { tenantId: input.tenantId, partnerTenantId: offer.partnerTenantId,
      planId: input.planId, retailPriceId: offer.retailPriceId!, planDisplayName: offer.displayName,
      gateway: value.gateway, credentialId: input.credentialId, idempotencyKey: input.idempotencyKey,
      subtotalInPaisa: offer.priceInPaisa, taxInPaisa: tax, amountInPaisa: amount, currency: offer.currency, periodMonths: 12,
      createdByUserId: input.userId, expiresAt: new Date(Date.now() + 60 * 60_000) } });
    await logAudit({ tenantId: input.tenantId, userId: input.userId, action: "CREATE", resource: "PartnerRetailCheckout", resourceId: saved.id,
      newValues: { partnerTenantId: saved.partnerTenantId, planId: saved.planId, amountInPaisa: amount, credentialId: saved.credentialId } }, tx);
    return saved;
  });
  if (row.status !== "CREATED" || row.gatewayOrderId) return publicCheckout(row);
  return publicCheckout(await openOrRecoverCheckout(row));
}

export async function checkPartnerRetailCheckout(tenantId: string, id: string) {
  const row = await prisma.partnerRetailCheckout.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Payment not found.");
  if (row.status === "PAID") return publicCheckout(row);
  if (row.paidAt) return publicCheckout((await fulfilCapturedCheckout(row.id, row.tenantId)) ?? row);
  if (!row.gatewayOrderId) return publicCheckout(await openOrRecoverCheckout(row));
  const { value } = await loadMerchantCredentials(row.partnerTenantId, row.credentialId);
  return publicCheckout(await recordResult(row, await checkMerchantIntent(value, row.gatewayOrderId), value));
}

/** Recover an uncertain create only from an authenticated provider lookup. */
export async function reconcilePartnerMerchantWebhook(partnerTenantId: string, credentialId: string, gatewayOrderId: string) {
  const { value } = await loadMerchantCredentials(partnerTenantId, credentialId);
  const result = await checkMerchantIntent(value, gatewayOrderId);
  const row = await prisma.partnerRetailCheckout.findFirst({ where: { id: result.reference, partnerTenantId, credentialId } });
  if (!row) return;
  return recordResult(row, result, value);
}
