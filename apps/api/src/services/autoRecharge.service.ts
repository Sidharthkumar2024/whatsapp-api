import { Worker } from "bullmq";
import { prisma, type PaymentOrder } from "@nexaflow/db";
import {
  WalletTransactionDirection,
  WalletTransactionType,
  WalletType,
} from "@nexaflow/shared";
import {
  getQueueConnection,
  getWalletReconciliationQueue,
  getWalletAutoRechargeQueue,
  QueueNames,
  trackWorker,
  type WalletReconciliationJobData,
} from "../lib/queue";
import { adjustWalletIdempotent } from "./wallet.service";
import { chargeWithSavedToken, isRazorpayConfigured, listRazorpayOrderPayments } from "../lib/razorpay";
import { chargeSavedPaymentMethod } from "../lib/stripe";
import { createInvoiceForAutoRecharge } from "./invoice.service";
import { AUTO_RECHARGE_ORDER_PREFIX } from "./paymentOrder.service";
import { settleCapturedRazorpayOrder } from "./razorpayWebhook.service";
import { hasVerifiedWalletPaymentMethod } from "./walletPaymentMethod.service";

// T-021: wallet auto-recharge.
//
// Wallets with autoRechargeEnabled=true AND a valid payment-method
// token get topped up automatically when they hit the low-balance
// threshold. We run on an HOURLY scheduler, dedupe by
// `lastAutoRechargeAt` (cooldown), and call into a per-provider
// "charge" implementation.
//
// Real charges require:
//   1. RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (or STRIPE_SECRET_KEY)
//   2. Wallet configured with provider + paymentMethodToken +
//      customerId (and billing email/contact for Razorpay) via the
//      billing settings page.
// Without env keys the provider libs refuse to charge (never fake
// success), so dev/test can exercise the loop safely.
//
// Stamping lastAutoRechargeAt happens regardless of success/failure
// so a stuck provider call doesn't loop-charge a card.

const SCAN_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
const SCAN_JOB_NAME = "wallet-auto-recharge-scan";
const COOLDOWN_HOURS = Number(
  process.env.AUTO_RECHARGE_COOLDOWN_HOURS ?? 6,
);
const MIN_RECHARGE_CREDITS = 100;
const MAX_RECHARGE_CREDITS = 1_000_000;
const RAZORPAY_LATE_CAPTURE_MS = 5 * 24 * 60 * 60 * 1000;

export interface ChargeOk {
  ok: true;
  providerChargeId: string;
  amountCredits: number;
  invoicePayment?: { amount: number; currency: string; provider: string };
}
export interface ChargeFail {
  ok: false;
  reason: string;
}
export type ChargeResult = ChargeOk | ChargeFail;

interface ChargeCandidate {
  walletId: string;
  tenantId: string;
  amountCredits: number;
  provider: string;
  paymentMethodToken: string;
  customerId: string;
  billingEmail: string | null;
  billingContact: string | null;
}

const razorpayAutoRechargeOrders = { gateway: "RAZORPAY", idempotencyKey: { startsWith: AUTO_RECHARGE_ORDER_PREFIX } } as const;
const pendingRazorpayOrders = { ...razorpayAutoRechargeOrders, status: "PENDING" } as const;

async function reconcileRazorpayOrder(order: PaymentOrder): Promise<string | null> {
  if (!order.gatewayOrderId) return null;
  const providerPayments = await listRazorpayOrderPayments(order.gatewayOrderId);
  const payments = providerPayments.filter(payment =>
    payment.order_id === order.gatewayOrderId && payment.amount === order.amount &&
    payment.currency === order.currency && /^pay_[A-Za-z0-9]+$/.test(payment.id)
  );
  const captured = payments.find(payment => payment.status === "captured");
  if (captured) {
    await settleCapturedRazorpayOrder(order, captured.id);
    return captured.id;
  }
  if (Date.now() - order.createdAt.getTime() > RAZORPAY_LATE_CAPTURE_MS &&
    payments.length === providerPayments.length && payments.every(payment => payment.status === "failed" || payment.status === "refunded")) {
    await prisma.paymentOrder.updateMany({
      where: { id: order.id, status: "PENDING" },
      data: { status: "FAILED", failureReason: "No Razorpay payment was captured before the late capture window ended." },
    });
  }
  return null;
}

async function reconcilePendingRazorpayOrders() {
  if (!isRazorpayConfigured()) return;
  const orders = await prisma.paymentOrder.findMany({ where: pendingRazorpayOrders, orderBy: { updatedAt: "asc" }, take: 20 });
  for (const order of orders) {
    // Move the checked row behind the other pending orders even if Razorpay is temporarily unavailable.
    try {
      const pending = await prisma.paymentOrder.updateMany({ where: { id: order.id, status: "PENDING" }, data: { updatedAt: new Date() } });
      if (!pending.count) continue;
      const paymentId = await reconcileRazorpayOrder(order);
      if (paymentId) await stampOutcome(order.walletId, { ok: true, providerChargeId: paymentId, amountCredits: order.walletCreditAmount ?? order.amount });
    } catch (error) {
      console.warn("[auto-recharge] pending Razorpay order lookup failed", order.id, error instanceof Error ? error.name : "UnknownError");
    }
  }
}

async function chargeViaRazorpay(
  c: ChargeCandidate,
): Promise<ChargeResult> {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    return {
      ok: false,
      reason:
        "Razorpay not configured (set RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET).",
    };
  }
  if (!c.billingEmail || !c.billingContact) {
    return {
      ok: false,
      reason:
        "Razorpay recurring charges need billing email + contact — re-save the payment method.",
    };
  }

  const pending = await prisma.paymentOrder.findFirst({ where: { ...pendingRazorpayOrders, walletId: c.walletId, tenantId: c.tenantId }, select: { id: true } });
  if (pending) return { ok: false, reason: "An earlier Razorpay auto-recharge is awaiting confirmation." };

  // Convert credits to paise (assuming 1 credit = 1 INR = 100 paise)
  const amountInPaise = c.amountCredits * 100;
  let orderId: string | undefined;

  const result = await chargeWithSavedToken({
    amount: amountInPaise,
    currency: "INR",
    customerId: c.customerId,
    token: c.paymentMethodToken,
    email: c.billingEmail,
    contact: c.billingContact,
    receipt: `ar_${c.walletId.slice(-12)}_${Date.now()}`,
    notes: {
      tenantId: c.tenantId,
      walletId: c.walletId,
      trigger: "auto_recharge",
    },
    beforeCharge: async (gatewayOrderId) => {
      const order = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT 1 FROM "Wallet" WHERE id = ${c.walletId} AND "tenantId" = ${c.tenantId} FOR UPDATE`;
        const now = new Date();
        const existing = await tx.paymentOrder.findFirst({ where: {
          ...razorpayAutoRechargeOrders, walletId: c.walletId, tenantId: c.tenantId,
          OR: [{ status: "PENDING" }, { createdAt: { gt: new Date(now.getTime() - COOLDOWN_HOURS * SCAN_INTERVAL_MS) } }],
        } });
        if (existing) throw new Error("A recent recurring order already exists for this wallet.");
        return tx.paymentOrder.create({ data: {
          tenantId: c.tenantId, walletId: c.walletId, walletType: WalletType.WHATSAPP_USAGE,
          gateway: "RAZORPAY", gatewayOrderId, status: "PENDING", amount: amountInPaise,
          currency: "INR", walletCreditAmount: c.amountCredits,
          idempotencyKey: `${AUTO_RECHARGE_ORDER_PREFIX}${c.walletId}:${now.toISOString().slice(0, 13)}`,
        } });
      });
      orderId = order.id;
    },
  });

  if (!orderId) return { ok: false, reason: result.error ?? "Razorpay order could not be recorded." };
  try {
    const order = await prisma.paymentOrder.findUnique({ where: { id: orderId } });
    if (order?.status === "SUCCEEDED" && result.paymentId) {
      return { ok: true, providerChargeId: result.paymentId, amountCredits: c.amountCredits };
    }
    if (order?.status === "PENDING") {
      const paymentId = await reconcileRazorpayOrder(order);
      if (paymentId) return { ok: true, providerChargeId: paymentId, amountCredits: c.amountCredits };
    }
  } catch (error) {
    console.warn("[auto-recharge] immediate Razorpay settlement failed", orderId, error instanceof Error ? error.name : "UnknownError");
  }

  return { ok: false, reason: result.error ?? "Razorpay auto-recharge is awaiting captured-payment confirmation." };
}

async function chargeViaStripe(
  c: ChargeCandidate,
): Promise<ChargeResult> {
  if (!process.env.STRIPE_SECRET_KEY) {
    return {
      ok: false,
      reason: "Stripe not configured (set STRIPE_SECRET_KEY).",
    };
  }

  // Convert credits to cents (assuming 1 credit = 1 USD = 100 cents)
  const amountInCents = c.amountCredits * 100;

  const result = await chargeSavedPaymentMethod({
    amount: amountInCents,
    currency: "USD",
    paymentMethodId: c.paymentMethodToken,
    customerId: c.customerId,
    description: `Auto-recharge for tenant ${c.tenantId}`,
    // One key per wallet per cooldown window: a worker crash + retry
    // inside the same hour collapses onto the same Stripe request.
    idempotencyKey: `ar_${c.walletId}_${new Date().toISOString().slice(0, 13)}`,
    metadata: {
      tenantId: c.tenantId,
      walletId: c.walletId,
      trigger: "auto_recharge",
    },
  });

  if (!result.success) {
    return {
      ok: false,
      reason: result.error ?? "Stripe charge failed",
    };
  }

  return {
    ok: true,
    providerChargeId: result.chargeId!,
    amountCredits: c.amountCredits,
    invoicePayment: { amount: amountInCents, currency: "USD", provider: "stripe" },
  };
}

function dispatchCharge(
  c: ChargeCandidate,
): Promise<ChargeResult> {
  const provider = c.provider.toLowerCase();
  if (provider === "razorpay") return chargeViaRazorpay(c);
  if (provider === "stripe") return chargeViaStripe(c);
  return Promise.resolve({
    ok: false,
    reason: `Unsupported payment provider: ${c.provider}`,
  });
}

export interface AutoRechargeAttempt {
  walletId: string;
  tenantId: string;
  result: ChargeResult;
}

export interface AutoRechargeScanSummary {
  scanned: number;
  attempted: number;
  succeeded: number;
  failed: number;
  attempts: AutoRechargeAttempt[];
}

/**
 * Run the scan: find eligible wallets, charge them, credit on success,
 * record the attempt either way.
 */
export async function scanAutoRecharge(): Promise<AutoRechargeScanSummary> {
  await reconcilePendingRazorpayOrders();
  // Eligible = ACTIVE wallet, auto-recharge enabled, has provider +
  // token + non-zero amount, balance ≤ threshold, NOT in cooldown.
  const cooldownCutoff = new Date(
    Date.now() - COOLDOWN_HOURS * 60 * 60 * 1000,
  );
  const candidates = await prisma.wallet.findMany({
    where: {
      status: "ACTIVE",
      type: WalletType.WHATSAPP_USAGE,
      autoRechargeEnabled: true,
      autoRechargeAmountCredits: { gt: 0 },
      autoRechargePaymentMethodBinding: { not: null },
      // Two OR clauses: never recharged before, OR last attempt was outside cooldown.
      OR: [
        { lastAutoRechargeAt: null },
        { lastAutoRechargeAt: { lt: cooldownCutoff } },
      ],
    },
    select: {
      id: true,
      tenantId: true,
      balanceCredits: true,
      lowBalanceThreshold: true,
      autoRechargeAmountCredits: true,
      autoRechargePaymentProvider: true,
      autoRechargePaymentMethodToken: true,
      autoRechargeCustomerId: true,
      autoRechargePaymentMethodBinding: true,
      autoRechargeBillingEmail: true,
      autoRechargeBillingContact: true,
    },
  });

  const summary: AutoRechargeScanSummary = {
    scanned: candidates.length,
    attempted: 0,
    succeeded: 0,
    failed: 0,
    attempts: [],
  };

  for (const w of candidates) {
    // Below-threshold check happens here (not in the SQL) because
    // `lowBalanceThreshold` is a column on the same row and Prisma
    // doesn't support column-vs-column comparisons in `where`.
    if (w.balanceCredits > w.lowBalanceThreshold) continue;

    // Config sanity — refuse to charge with missing tokens.
    if (
      !w.autoRechargePaymentProvider ||
      !w.autoRechargePaymentMethodToken ||
      !w.autoRechargeCustomerId ||
      !hasVerifiedWalletPaymentMethod(w)
    ) {
      const fail: ChargeFail = {
        ok: false,
        reason:
          "Reconnect the verified payment method before automatic recharge can run.",
      };
      await stampOutcome(w.id, fail);
      summary.attempts.push({ walletId: w.id, tenantId: w.tenantId, result: fail });
      summary.attempted += 1;
      summary.failed += 1;
      continue;
    }
    // Range guard (operator could have set 0 or absurd value).
    const amount = Math.min(
      MAX_RECHARGE_CREDITS,
      Math.max(MIN_RECHARGE_CREDITS, w.autoRechargeAmountCredits),
    );

    const candidate: ChargeCandidate = {
      walletId: w.id,
      tenantId: w.tenantId,
      amountCredits: amount,
      provider: w.autoRechargePaymentProvider,
      paymentMethodToken: w.autoRechargePaymentMethodToken,
      customerId: w.autoRechargeCustomerId,
      billingEmail: w.autoRechargeBillingEmail,
      billingContact: w.autoRechargeBillingContact,
    };

    const claim = await prisma.wallet.updateMany({
      where: {
        id: w.id, tenantId: w.tenantId, status: "ACTIVE", autoRechargeEnabled: true,
        autoRechargeAmountCredits: w.autoRechargeAmountCredits,
        lowBalanceThreshold: w.lowBalanceThreshold,
        balanceCredits: { lte: w.lowBalanceThreshold },
        autoRechargePaymentMethodBinding: w.autoRechargePaymentMethodBinding,
        autoRechargePaymentProvider: w.autoRechargePaymentProvider,
        autoRechargePaymentMethodToken: w.autoRechargePaymentMethodToken,
        autoRechargeCustomerId: w.autoRechargeCustomerId,
        OR: [{ lastAutoRechargeAt: null }, { lastAutoRechargeAt: { lt: cooldownCutoff } }],
      },
      data: { lastAutoRechargeAt: new Date() },
    });
    if (!claim.count) continue;

    summary.attempted += 1;
    const result = await dispatchCharge(candidate);
    await stampOutcome(w.id, result);
    summary.attempts.push({
      walletId: w.id,
      tenantId: w.tenantId,
      result,
    });

    if (result.ok && result.invoicePayment) {
      // Credit the wallet via the standard ledger path so the
      // reconciliation worker sees the entry as a normal CREDIT.
      // Idempotent on (wallet, "AutoRecharge", providerChargeId): a
      // worker retry after a crash can't double-credit.
      try {
        const credit = await adjustWalletIdempotent({
          tenantId: w.tenantId,
          walletType: WalletType.WHATSAPP_USAGE,
          actorUserId: null,
          type: WalletTransactionType.AUTO_RECHARGE,
          direction: WalletTransactionDirection.CREDIT,
          amountCredits: result.amountCredits,
          reason: `Auto-recharge via ${candidate.provider} (charge ${result.providerChargeId})`,
          referenceType: "AutoRecharge",
          referenceId: result.providerChargeId,
          metadata: { autoRechargeInvoice: result.invoicePayment },
        });
        try {
          await createInvoiceForAutoRecharge(w.tenantId, credit.transaction.id);
        } catch (error) {
          console.warn("[auto-recharge] invoice issuance failed after wallet credit", credit.transaction.id, error instanceof Error ? error.name : "UnknownError");
        }
        summary.succeeded += 1;
      } catch (err) {
        console.error(
          "[auto-recharge] credit failed AFTER provider charge — manual reconciliation needed:",
          err,
        );
        // The provider charged the card but we couldn't credit. Mark
        // failed for the summary; the audit log + provider record
        // are the receipt. Reconciliation worker will surface the
        // ledger inconsistency.
        summary.failed += 1;
      }
    } else if (result.ok) {
      // Razorpay credits and invoices from its stored PaymentOrder.
      summary.succeeded += 1;
    } else {
      summary.failed += 1;
    }
  }

  return summary;
}

async function stampOutcome(walletId: string, result: ChargeResult): Promise<void> {
  try {
    await prisma.wallet.update({
      where: { id: walletId },
      data: {
        lastAutoRechargeAt: new Date(),
        lastAutoRechargeError: result.ok ? null : result.reason.slice(0, 500),
      },
    });
  } catch (err) {
    console.warn("[auto-recharge] stamp failed:", (err as Error).message);
  }
}

// ----------------------------------------------------------------------------
// The auto-recharge worker has its own queue so another wallet worker cannot consume its jobs.
// ----------------------------------------------------------------------------

let autoRechargeWorker: Worker<WalletReconciliationJobData> | null = null;

export async function startAutoRechargeWorker(): Promise<void> {
  if (autoRechargeWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[auto-recharge] database unavailable; worker not started.");
    return;
  }
  const q = getWalletAutoRechargeQueue();
  try {
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
    await getWalletReconciliationQueue().removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
  } catch (err) {
    console.warn(
      "[auto-recharge] could not register scheduler:",
      (err as Error).message,
    );
    return;
  }
  autoRechargeWorker = new Worker<WalletReconciliationJobData>(
    QueueNames.WALLET_AUTO_RECHARGE,
    async () => {
      const summary = await scanAutoRecharge();
      if (summary.attempted > 0) {
        console.log(
          `[auto-recharge] scan: ${summary.attempted} attempts (${summary.succeeded} ok, ${summary.failed} failed)`,
        );
      }
    },
    {
      connection: getQueueConnection(),
      concurrency: 1,
    },
  );
  autoRechargeWorker.on("failed", (job, err) => {
    if (job?.name !== SCAN_JOB_NAME) return;
    console.error(`[auto-recharge] job ${job?.id} failed:`, err?.message);
  });
  trackWorker(autoRechargeWorker);
}

export function stopAutoRechargeWorker(): void {
  if (!autoRechargeWorker) return;
  void autoRechargeWorker.close();
  autoRechargeWorker = null;
}
