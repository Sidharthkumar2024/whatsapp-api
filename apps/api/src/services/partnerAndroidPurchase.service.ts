import { prisma, type PartnerAndroidOrder, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { partnerWebOrigin } from "../lib/webOrigins";
import { logAudit } from "./audit.service";
import { getCustomerPlanCheckoutTax } from "./customerPlanCheckoutTax.service";
import { createInvoiceForPartnerAndroidOrder } from "./invoice.service";
import { isPartnerAndroidRunnerReady } from "./partnerAndroidBuildConfig";
import { checkMerchantIntent, createMerchantIntent, findSwiftUpiIntent, type MerchantResult } from "./partnerMerchantClient";
import { loadPlatformSwiftUpiCredentials } from "./platformSwiftUpiSettings.service";
import { assertPartnerPaymentOwner as assertPartnerOwner, type PartnerPaymentOwner as Owner } from "./partnerPaymentOwner.service";

const amountPaise = 3_500_000;
const itemName = "Branded Android APK";
const linkLifetimeMs = 60 * 60_000;
const minimumLinkLifetimeMs = 3 * 60_000;
const unsettledStatuses = ["CREATED", "PENDING", "REVIEW"] as const;
const runnerUnavailable = "Automatic Android builds are temporarily unavailable. Try again before paying.";
const gatewayUnavailable = "SwiftUPI is unavailable for new payments.";
const providerMismatch = () => new ApiError(
  ErrorCodes.BAD_REQUEST, 502, "SwiftUPI could not confirm this Android APK order.",
);

type PurchaseDb = Pick<Prisma.TransactionClient, "tenant" | "domain" | "platformSetting">;
type Gateway = NonNullable<Awaited<ReturnType<typeof loadPlatformSwiftUpiCredentials>>>;
const verifiedCustomerDomain = {
  portalType: "CUSTOMER", status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE",
} satisfies Prisma.DomainWhereInput;

async function purchasePrerequisites(db: PurchaseDb, tenantId: string, now = new Date()) {
  const [partner, domain, { taxBps }] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        domainAsleepSince: true,
        partnerTierPaidUntil: true,
        partnerTier: { select: { isActive: true, whiteLabel: true, feePaise: true } },
        partnerSmtpConfig: { select: { enabled: true, verifiedAt: true, passwordCipher: true } },
      },
    }),
    db.domain.findFirst({
      where: { tenantId, ...verifiedCustomerDomain },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true, domain: true },
    }),
    getCustomerPlanCheckoutTax(db),
  ]);

  const tier = partner?.partnerTier;
  if (!tier?.isActive || !tier.whiteLabel || tier.feePaise <= 0 ||
    !partner?.partnerTierPaidUntil || partner.partnerTierPaidUntil <= now) {
    return { reason: "Activate your paid White-label plan before purchasing an Android APK." } as const;
  }
  if (partner.domainAsleepSince || !domain) {
    return { reason: "Activate a verified customer domain in White-label setup before purchasing an Android APK." } as const;
  }
  const smtp = partner.partnerSmtpConfig;
  if (!smtp?.enabled || !smtp.verifiedAt || !smtp.passwordCipher) {
    return { reason: "Verify and enable SMTP in White-label setup before purchasing an Android APK." } as const;
  }
  if (taxBps === null) {
    return { reason: "The platform checkout tax settings are incomplete." } as const;
  }

  const subtotalPaise = Math.round(amountPaise * 10_000 / (10_000 + taxBps));
  return { domain, subtotalPaise, taxPaise: amountPaise - subtotalPaise } as const;
}

async function lockPartnerAndroidOrders(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`partner-android-order:${tenantId}`}, 0))`;
}

const includeBuild = { build: true } as const;
type OrderWithBuild = Prisma.PartnerAndroidOrderGetPayload<{ include: typeof includeBuild }>;

async function currentOrder(tenantId: string) {
  const paid = await prisma.partnerAndroidOrder.findFirst({
    where: { tenantId, status: "PAID" }, include: includeBuild,
  });
  return paid ?? prisma.partnerAndroidOrder.findFirst({
    where: { tenantId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: includeBuild,
  });
}

async function checkoutView(owner: Owner, order: OrderWithBuild | null) {
  let purchaseBlockReason: string | null = null;
  let exposeCheckoutUrl = false;
  let mayStartCheckout = !order || order.status === "EXPIRED";
  const entitlement = order?.status === "PAID" && order.paidAt
    ? { orderId: order.id, activatedAt: order.paidAt }
    : null;
  if (!entitlement) {
    const [prerequisites, gateway, runnerReady] = await Promise.all([
      purchasePrerequisites(prisma, owner.tenantId),
      loadPlatformSwiftUpiCredentials(),
      isPartnerAndroidRunnerReady(),
    ]);
    purchaseBlockReason = prerequisites.reason ?? (!runnerReady ? runnerUnavailable : !gateway ? gatewayUnavailable : null);
    const existingLinkAvailable = Boolean(order && order.gatewayCredentialId === gateway?.credentialId &&
      order.brandDomainId === prerequisites.domain?.id && order.brandDomain === prerequisites.domain?.domain &&
      order.expiresAt > new Date());
    mayStartCheckout ||= order?.status === "CREATED" && existingLinkAvailable;
    exposeCheckoutUrl = !purchaseBlockReason && order?.status === "PENDING" && existingLinkAvailable;
  }
  const build = order?.build ?? null;
  const downloadEligible = entitlement && build?.status === "PUBLISHED" && build.publishedAt &&
    build.artifactFile && build.artifactSha256 && build.artifactBytes;
  const publishedDomain = downloadEligible
    ? await prisma.domain.findFirst({
      where: { id: build.brandDomainId, domain: build.brandDomain, tenantId: owner.tenantId,
        tenant: { domainAsleepSince: null }, ...verifiedCustomerDomain },
      select: { domain: true },
    })
    : null;

  return {
    pricePaise: amountPaise,
    currency: "INR" as const,
    canPurchase: !entitlement && !purchaseBlockReason && mayStartCheckout,
    purchaseBlockReason,
    entitlement,
    order: order ? {
      id: order.id, status: order.status, amountPaise: order.amountPaise,
      checkoutUrl: exposeCheckoutUrl ? order.paymentUrl : null,
      createdAt: order.createdAt, expiresAt: order.expiresAt,
    } : null,
    build: build ? {
      id: build.id, status: build.status, createdAt: build.createdAt, updatedAt: build.updatedAt,
      publishedAt: build.publishedAt, attempts: build.attempts, versionCode: build.versionCode,
      downloadUrl: publishedDomain ? `https://${publishedDomain.domain}/app/android.apk` : null,
      failureMessage: build.failureMessage,
    } : null,
  };
}

export async function getPartnerAndroidCheckout(owner: Owner) {
  await assertPartnerOwner(prisma, owner);
  return checkoutView(owner, await currentOrder(owner.tenantId));
}

function assertMatchingOrder(order: PartnerAndroidOrder, result: MerchantResult, live: boolean) {
  if (result.reference !== order.id || (order.gatewayOrderId && order.gatewayOrderId !== result.id) ||
    result.amountInPaisa !== order.amountPaise || result.currency !== "INR" || result.live !== live) {
    throw providerMismatch();
  }
}

async function recordProviderResult(order: PartnerAndroidOrder, result: MerchantResult, live: boolean) {
  assertMatchingOrder(order, result, live);
  await prisma.$transaction(async tx => {
    await lockPartnerAndroidOrders(tx, order.tenantId);
    const stored = await tx.partnerAndroidOrder.findUniqueOrThrow({ where: { id: order.id } });
    assertMatchingOrder(stored, result, live);
    if (stored.status === "PAID") return;

    if (result.paid) {
      const paidAt = new Date();
      await createInvoiceForPartnerAndroidOrder(tx, { ...stored, paidAt });
      await tx.partnerAndroidOrder.update({
        where: { id: stored.id },
        data: { status: "PAID", paidAt, gatewayOrderId: result.id, paymentUrl: null },
      });
      await tx.partnerAndroidBuild.create({ data: {
        orderId: stored.id, tenantId: stored.tenantId,
        brandDomainId: stored.brandDomainId, brandDomain: stored.brandDomain,
      } });
      await logAudit({
        tenantId: stored.tenantId, userId: stored.createdByUserId, action: "UPDATE",
        resource: "PartnerAndroidOrder", resourceId: stored.id,
        newValues: { status: "PAID", amountPaise: stored.amountPaise },
      }, tx);
      return;
    }

    if (stored.status === "EXPIRED") return;
    await tx.partnerAndroidOrder.update({
      where: { id: stored.id },
      data: {
        status: result.failed ? "EXPIRED" : "PENDING",
        gatewayOrderId: result.id,
        paymentUrl: result.failed ? null : result.paymentUrl ?? stored.paymentUrl,
      },
    });
  });
}

async function reconcileOrder(order: PartnerAndroidOrder, options: { openWith?: Gateway; providerOrderId?: string } = {}) {
  if (order.status === "PAID") return;
  if (options.providerOrderId && order.gatewayOrderId && options.providerOrderId !== order.gatewayOrderId) throw providerMismatch();
  const gateway = await loadPlatformSwiftUpiCredentials({ credentialId: order.gatewayCredentialId });
  if (!gateway) throw providerMismatch();
  const live = gateway.value.mode === "live";
  const providerOrderId = options.providerOrderId ?? order.gatewayOrderId;
  if (providerOrderId) {
    const result = await checkMerchantIntent(gateway.value, providerOrderId);
    if (result.id !== providerOrderId || (options.providerOrderId && !result.paid)) throw providerMismatch();
    await recordProviderResult(order, result, live);
    return;
  }

  const recovered = await findSwiftUpiIntent(gateway.value, order.id);
  if (recovered) {
    await recordProviderResult(order, recovered, live);
    return;
  }
  if (order.expiresAt <= new Date()) {
    await prisma.partnerAndroidOrder.updateMany({
      where: { id: order.id, status: "CREATED", gatewayOrderId: null },
      data: { status: "EXPIRED" },
    });
    return;
  }
  if (options.openWith?.credentialId !== order.gatewayCredentialId ||
    order.expiresAt.getTime() - Date.now() < minimumLinkLifetimeMs) return;

  const returnUrl = new URL("/partner/android-app", partnerWebOrigin());
  if (process.env.NODE_ENV === "production" && returnUrl.protocol !== "https:") throw providerMismatch();
  returnUrl.searchParams.set("order", order.id);
  const result = await createMerchantIntent(gateway.value, {
    id: order.id, amountInPaisa: order.amountPaise, currency: "INR",
    expiresAt: order.expiresAt, returnUrl: returnUrl.toString(), description: itemName,
  });
  await recordProviderResult(order, result, live);
}

export async function beginPartnerAndroidCheckout(input: Owner & { expectedAmountPaise: number; idempotencyKey: string }) {
  await assertPartnerOwner(prisma, input);
  if (input.expectedAmountPaise !== amountPaise) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Review the current Android APK price before paying.");
  }
  const [gateway, runnerReady] = await Promise.all([loadPlatformSwiftUpiCredentials(), isPartnerAndroidRunnerReady()]);
  const { order, mayOpen } = await prisma.$transaction(async tx => {
    await lockPartnerAndroidOrders(tx, input.tenantId);
    await assertPartnerOwner(tx, input);
    const paid = await tx.partnerAndroidOrder.findFirst({ where: { tenantId: input.tenantId, status: "PAID" } });
    if (paid) return { order: paid, mayOpen: false };
    const existing = await tx.partnerAndroidOrder.findFirst({
      where: {
        tenantId: input.tenantId,
        OR: [{ idempotencyKey: input.idempotencyKey }, { status: { in: [...unsettledStatuses] } }],
      },
      orderBy: { createdAt: "desc" },
    });
    const readiness = await purchasePrerequisites(tx, input.tenantId);
    const reason = readiness.reason ?? (!runnerReady ? runnerUnavailable : !gateway ? gatewayUnavailable : null);
    if (existing) {
      return { order: existing, mayOpen: !reason && readiness.domain?.id === existing.brandDomainId &&
        readiness.domain?.domain === existing.brandDomain && existing.status === "CREATED" };
    }
    if (reason || !gateway || !readiness.domain) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, reason ?? gatewayUnavailable);
    }
    const created = await tx.partnerAndroidOrder.create({ data: {
      tenantId: input.tenantId, createdByUserId: input.userId, idempotencyKey: input.idempotencyKey,
      gatewayCredentialId: gateway.credentialId, amountPaise,
      subtotalPaise: readiness.subtotalPaise, taxPaise: readiness.taxPaise,
      brandDomainId: readiness.domain.id, brandDomain: readiness.domain.domain,
      expiresAt: new Date(Date.now() + linkLifetimeMs),
    } });
    await logAudit({
      tenantId: input.tenantId, userId: input.userId, action: "CREATE",
      resource: "PartnerAndroidOrder", resourceId: created.id,
      newValues: { amountPaise },
    }, tx);
    return { order: created, mayOpen: true };
  });
  if (order.status !== "EXPIRED") {
    await reconcileOrder(order, { openWith: mayOpen ? gateway ?? undefined : undefined });
  }
  return checkoutView(input, await currentOrder(input.tenantId));
}

export async function checkPartnerAndroidOrder(owner: Owner, id: string) {
  await assertPartnerOwner(prisma, owner);
  const order = await prisma.partnerAndroidOrder.findFirst({ where: { id, tenantId: owner.tenantId } });
  if (!order) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Android APK order not found.");
  await reconcileOrder(order);
  return checkoutView(owner, await currentOrder(owner.tenantId));
}

export async function retryPartnerAndroidBuild(owner: Owner) {
  await assertPartnerOwner(prisma, owner);
  const paidOrder = await prisma.partnerAndroidOrder.findFirst({
    where: { tenantId: owner.tenantId, status: "PAID", paidAt: { not: null } }, include: includeBuild,
  });
  const build = paidOrder?.build;
  if (!paidOrder || !build) throw new ApiError(ErrorCodes.CONFLICT, 409, "A paid Android APK order is required.");
  if (build.status !== "FAILED") return checkoutView(owner, paidOrder);
  if (!await isPartnerAndroidRunnerReady()) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, runnerUnavailable);
  }
  await prisma.$transaction(async tx => {
    await lockPartnerAndroidOrders(tx, owner.tenantId);
    await assertPartnerOwner(tx, owner);
    const domain = await tx.domain.findFirst({
      where: { id: build.brandDomainId, domain: build.brandDomain, tenantId: owner.tenantId,
        tenant: { domainAsleepSince: null }, ...verifiedCustomerDomain },
      select: { id: true },
    });
    if (!domain) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Verify the original customer domain in White-label setup before retrying the build.");
    }
    const queued = await tx.partnerAndroidBuild.updateMany({
      where: {
        id: build.id, tenantId: owner.tenantId, orderId: paidOrder.id, status: "FAILED",
        order: { status: "PAID", paidAt: { not: null } },
      },
      data: {
        status: "QUEUED", attempts: 0, nextAttemptAt: new Date(),
        leaseUntil: null, leaseToken: null, failureMessage: null,
      },
    });
    if (queued.count) {
      await logAudit({
        tenantId: owner.tenantId, userId: owner.userId, action: "UPDATE",
        resource: "PartnerAndroidBuild", resourceId: build.id,
        newValues: { status: "QUEUED", orderId: paidOrder.id },
      }, tx);
    }
  });
  return checkoutView(owner, await currentOrder(owner.tenantId));
}

export async function handlePaidPartnerAndroidOrder(id: string, providerOrderId: string, credentialId: string) {
  const order = await prisma.partnerAndroidOrder.findFirst({ where: { id, gatewayCredentialId: credentialId } });
  if (order) await reconcileOrder(order, { providerOrderId });
}

/** Recover paid orders if a provider callback never arrives. This never creates an external payment intent. */
export async function reconcilePendingPartnerAndroidOrders() {
  const now = new Date();
  const orders = await prisma.partnerAndroidOrder.findMany({
    where: { status: { in: [...unsettledStatuses] }, nextCheckAt: { lte: now } },
    orderBy: [{ nextCheckAt: "asc" }, { id: "asc" }],
    take: 12,
  });
  await Promise.all(orders.map(async order => {
    const claim = await prisma.partnerAndroidOrder.updateMany({
      where: { id: order.id, status: order.status, nextCheckAt: order.nextCheckAt },
      data: { nextCheckAt: new Date(now.getTime() + 120_000) },
    });
    if (!claim.count) return;
    try {
      await reconcileOrder(order);
    } catch (error) {
      console.warn("[partner-android] could not reconcile payment", order.id, error instanceof Error ? error.name : "UnknownError");
    }
  }));
}
