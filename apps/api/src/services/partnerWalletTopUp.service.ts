import { prisma, type PaymentOrder, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { partnerWebOrigin } from "../lib/webOrigins";
import { logAudit } from "./audit.service";
import { createInvoiceForPartnerWalletTopUp } from "./invoice.service";
import { MAX_AMOUNT_UNITS, MIN_AMOUNT_UNITS, sanitizeRechargeAmount } from "./paymentOrder.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";
import { checkMerchantIntent, createMerchantIntent, findSwiftUpiIntent, type MerchantResult } from "./partnerMerchantClient";
import { assertPartnerPaymentOwner, type PartnerPaymentOwner } from "./partnerPaymentOwner.service";
import { loadPlatformSwiftUpiCredentials } from "./platformSwiftUpiSettings.service";
import { creditCapturedSwiftUpiPartnerTopUpInTransaction } from "./wallet.service";

const orderScope = { gateway: "SWIFTUPI", walletType: "PARTNER_CREDIT" } as const;
const openStatuses = ["CREATED", "PENDING"] as const;
const linkLifetimeMs = 60 * 60_000;
const minimumLinkLifetimeMs = 3 * 60_000;
const gatewayUnavailable = () => new ApiError(ErrorCodes.CONFLICT, 409, "SwiftUPI partner wallet funding is unavailable.");
const providerMismatch = () => new ApiError(ErrorCodes.BAD_REQUEST, 502, "SwiftUPI could not confirm this wallet payment.");
type Gateway = NonNullable<Awaited<ReturnType<typeof loadPlatformSwiftUpiCredentials>>>;

async function lockTopUps(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`partner-wallet-top-up:${tenantId}`}, 0))`;
}

async function latestTopUp(tenantId: string) {
  return prisma.paymentOrder.findFirst({
    where: { tenantId, ...orderScope },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

async function topUpView(tenantId: string, order: PaymentOrder | null) {
  const [gateway, wallet] = await Promise.all([
    loadPlatformSwiftUpiCredentials(),
    prisma.wallet.findUnique({
      where: { tenantId_type: { tenantId, type: "PARTNER_CREDIT" } },
      select: { status: true },
    }),
  ]);
  const available = Boolean(gateway) && wallet?.status !== "SUSPENDED";
  const validLink = available && order?.status === "PENDING" &&
    order.swiftUpiCredentialId === gateway?.credentialId &&
    order.swiftUpiExpiresAt && order.swiftUpiExpiresAt > new Date();
  return {
    available, currency: "INR" as const, minimumPaise: MIN_AMOUNT_UNITS, maximumPaise: MAX_AMOUNT_UNITS,
    order: order ? {
      id: order.id, status: order.status, amountPaise: order.amount,
      walletCredits: order.walletCreditAmount ?? order.amount,
      checkoutUrl: validLink ? order.swiftUpiCheckoutUrl : null,
      expiresAt: order.swiftUpiExpiresAt,
    } : null,
  };
}

export async function getPartnerWalletTopUp(owner: PartnerPaymentOwner) {
  await assertPartnerPaymentOwner(prisma, owner);
  return topUpView(owner.tenantId, await latestTopUp(owner.tenantId));
}

function assertMatchingPayment(order: PaymentOrder, result: MerchantResult, live: boolean) {
  if (order.gateway !== "SWIFTUPI" || order.walletType !== "PARTNER_CREDIT" || order.currency !== "INR" ||
    order.walletCreditAmount !== order.amount || result.reference !== order.id ||
    (order.gatewayOrderId && result.id !== order.gatewayOrderId) || result.amountInPaisa !== order.amount ||
    result.currency !== "INR" || result.live !== live) throw providerMismatch();
}

async function recordPayment(order: PaymentOrder, result: MerchantResult, live: boolean) {
  assertMatchingPayment(order, result, live);
  await partnerCommerceTransaction(async tx => {
    await lockTopUps(tx, order.tenantId);
    const current = await tx.paymentOrder.findUniqueOrThrow({ where: { id: order.id } });
    assertMatchingPayment(current, result, live);
    if (current.ledgerTransactionId || current.status === "SUCCEEDED") return;

    if (result.paid) {
      const credit = await creditCapturedSwiftUpiPartnerTopUpInTransaction(tx, current, result.id);
      const paidAt = new Date();
      await tx.paymentOrder.update({
        where: { id: current.id },
        data: { status: "SUCCEEDED", gatewayOrderId: result.id, ledgerTransactionId: credit.transaction.id,
          paidAt, swiftUpiCheckoutUrl: null, swiftUpiNextCheckAt: null },
      });
      await createInvoiceForPartnerWalletTopUp(tx, { ...current, paidAt });
      return;
    }

    if (current.status !== "CREATED" && current.status !== "PENDING") return;
    await tx.paymentOrder.update({
      where: { id: current.id },
      data: {
        status: result.failed ? "EXPIRED" : "PENDING",
        gatewayOrderId: result.id,
        swiftUpiCheckoutUrl: result.failed ? null : result.paymentUrl ?? current.swiftUpiCheckoutUrl,
        ...(result.failed ? { swiftUpiNextCheckAt: null } : {}),
      },
    });
  });
}

async function reconcileTopUp(order: PaymentOrder, options: { openWith?: Gateway; providerOrderId?: string } = {}) {
  if (order.status === "SUCCEEDED" || order.ledgerTransactionId) return;
  const credentialId = order.swiftUpiCredentialId;
  const expiresAt = order.swiftUpiExpiresAt;
  if (!credentialId || !expiresAt ||
    (options.providerOrderId && order.gatewayOrderId && options.providerOrderId !== order.gatewayOrderId)) throw providerMismatch();
  const gateway = await loadPlatformSwiftUpiCredentials({ credentialId });
  if (!gateway) throw providerMismatch();
  const live = gateway.value.mode === "live";
  const providerOrderId = options.providerOrderId ?? order.gatewayOrderId;
  if (providerOrderId) {
    const result = await checkMerchantIntent(gateway.value, providerOrderId);
    if (result.id !== providerOrderId || (options.providerOrderId && !result.paid)) throw providerMismatch();
    await recordPayment(order, result, live);
    return;
  }
  const recovered = await findSwiftUpiIntent(gateway.value, order.id);
  if (recovered) {
    await recordPayment(order, recovered, live);
    return;
  }
  if (expiresAt <= new Date()) {
    await prisma.paymentOrder.updateMany({
      where: { id: order.id, ...orderScope, status: "CREATED", gatewayOrderId: null },
      data: { status: "EXPIRED", swiftUpiNextCheckAt: null },
    });
    return;
  }
  if (order.status !== "CREATED" || options.openWith?.credentialId !== credentialId ||
    expiresAt.getTime() - Date.now() < minimumLinkLifetimeMs) return;
  const returnUrl = new URL("/partner/wallet", partnerWebOrigin());
  if (process.env.NODE_ENV === "production" && returnUrl.protocol !== "https:") throw providerMismatch();
  returnUrl.searchParams.set("topUpOrder", order.id);
  const result = await createMerchantIntent(gateway.value, {
    id: order.id, amountInPaisa: order.amount, currency: "INR",
    expiresAt, returnUrl: returnUrl.toString(), description: "Partner wallet top-up",
  });
  await recordPayment(order, result, live);
}

export async function beginPartnerWalletTopUp(input: PartnerPaymentOwner & { amountPaise: number; idempotencyKey: string }) {
  const amount = sanitizeRechargeAmount(input.amountPaise);
  await assertPartnerPaymentOwner(prisma, input);
  const gateway = await loadPlatformSwiftUpiCredentials();
  const order = await partnerCommerceTransaction(async tx => {
    await lockTopUps(tx, input.tenantId);
    await assertPartnerPaymentOwner(tx, input);
    const wallet = await tx.wallet.upsert({
      where: { tenantId_type: { tenantId: input.tenantId, type: "PARTNER_CREDIT" } },
      create: { tenantId: input.tenantId, type: "PARTNER_CREDIT" },
      update: {},
      select: { id: true, status: true, balanceCredits: true },
    });
    if (wallet.status !== "ACTIVE") throw new ApiError(ErrorCodes.CONFLICT, 409, "The partner wallet is suspended.");

    const replay = await tx.paymentOrder.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey } },
    });
    if (replay && (replay.gateway !== "SWIFTUPI" || replay.walletType !== "PARTNER_CREDIT")) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Start a new checkout for this partner wallet.");
    }
    const existing = replay ?? await tx.paymentOrder.findFirst({
      where: { tenantId: input.tenantId, ...orderScope, status: { in: [...openStatuses] } },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      if (existing.amount !== amount) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Check the existing wallet payment before choosing a different amount.");
      }
      return existing;
    }
    if (!gateway) throw gatewayUnavailable();
    if (wallet.balanceCredits > 2_147_483_647 - amount) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "That amount exceeds the wallet balance limit.");
    }
    const next = await tx.paymentOrder.create({ data: {
      ...orderScope, tenantId: input.tenantId, walletId: wallet.id,
      currency: "INR", amount, walletCreditAmount: amount, idempotencyKey: input.idempotencyKey,
      createdByUserId: input.userId, swiftUpiCredentialId: gateway.credentialId,
      swiftUpiExpiresAt: new Date(Date.now() + linkLifetimeMs), swiftUpiNextCheckAt: new Date(),
    } });
    await logAudit({
      tenantId: next.tenantId, userId: input.userId, action: "CREATE",
      resource: "payment_order", resourceId: next.id, newValues: { gateway: "SWIFTUPI", amount },
    }, tx);
    return next;
  });
  if (order.status === "CREATED" || order.status === "PENDING") {
    await reconcileTopUp(order, { openWith: gateway ?? undefined });
  }
  return topUpView(input.tenantId, await prisma.paymentOrder.findUnique({ where: { id: order.id } }));
}

export async function verifyPartnerWalletTopUp(owner: PartnerPaymentOwner, id: string) {
  await assertPartnerPaymentOwner(prisma, owner);
  const order = await prisma.paymentOrder.findFirst({ where: { id, tenantId: owner.tenantId, ...orderScope } });
  if (!order) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner wallet payment not found.");
  await reconcileTopUp(order);
  return topUpView(owner.tenantId, await prisma.paymentOrder.findUnique({ where: { id: order.id } }));
}

export async function handlePaidPartnerWalletTopUp(id: string, providerOrderId: string, credentialId: string) {
  const order = await prisma.paymentOrder.findFirst({ where: { id, ...orderScope, swiftUpiCredentialId: credentialId } });
  if (order) await reconcileTopUp(order, { providerOrderId });
}

export async function reconcilePendingPartnerWalletTopUps() {
  const now = new Date();
  const orders = await prisma.paymentOrder.findMany({
    where: { ...orderScope, status: { in: [...openStatuses] }, swiftUpiNextCheckAt: { lte: now } },
    orderBy: [{ swiftUpiNextCheckAt: "asc" }, { id: "asc" }],
    take: 12,
  });
  await Promise.all(orders.map(async (order) => {
    const claimed = await prisma.paymentOrder.updateMany({
      where: { id: order.id, status: order.status, swiftUpiNextCheckAt: order.swiftUpiNextCheckAt },
      data: { swiftUpiNextCheckAt: new Date(now.getTime() + 120_000) },
    });
    if (!claimed.count) return;
    try {
      await reconcileTopUp(order);
    } catch (error) {
      console.warn("[partner-wallet] could not reconcile top-up", order.id, error instanceof Error ? error.name : "UnknownError");
    }
  }));
}


let fundingTimer: ReturnType<typeof setInterval> | null = null;
let checkingFunding = false;

/** Lost callbacks are recovered independently of the six-hour ledger drift scan. */
export function startPartnerWalletTopUpWorker() {
  if (fundingTimer) return;
  const check = async () => {
    if (checkingFunding) return;
    checkingFunding = true;
    try { await reconcilePendingPartnerWalletTopUps(); }
    catch (error) { console.warn("[partner-wallet] funding recovery failed", error instanceof Error ? error.name : "UnknownError"); }
    finally { checkingFunding = false; }
  };
  fundingTimer = setInterval(() => { void check(); }, 120_000);
  fundingTimer.unref();
  void check();
}

export function stopPartnerWalletTopUpWorker() {
  if (fundingTimer) clearInterval(fundingTimer);
  fundingTimer = null;
}
