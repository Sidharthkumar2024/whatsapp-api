// ============================================================================
// Stripe webhook handler (Claude FINAL §4, slice 13)
//
// Mirrors razorpayWebhook.service.ts — three layers of idempotency
// (PaymentWebhookLog UNIQUE + WalletTransaction UNIQUE + PaymentOrder
// state machine) keep a Stripe retry from double-crediting.
//
// Stripe events we care about:
//   payment_intent.succeeded  → CREDIT wallet + transition to SUCCEEDED
//   payment_intent.payment_failed → transition to FAILED
//   charge.refunded → not handled (refund flow is its own slice)
// ============================================================================

import { accrueCustomerReferral } from "./customerReferral.service";
import {
  prisma,
  Prisma,
  type PaymentGateway,
  type PaymentOrder,
  type PaymentWebhookSignatureStatus,
} from "@nexaflow/db";
import {
  WalletTransactionDirection,
  WalletTransactionType,
  WalletType,
} from "@nexaflow/shared";
import { adjustWalletIdempotent } from "./wallet.service";
import { accruePartnerCommission } from "./partnerCommission.service";
import { assertCanTransitionStatus } from "./paymentOrder.service";
import { createInvoiceForPaymentOrder } from "./invoice.service";
import { applyRefundReversal } from "./refund.service";
import {
  redeemCouponForPaymentOrder,
  releaseCouponForPaymentOrder,
} from "./partnerCoupon.service";

export interface StripeWebhookContext {
  rawBody: string;
  payload: StripeEvent;
  signatureStatus: PaymentWebhookSignatureStatus;
}

export interface StripeEvent {
  id: string;
  type: string; // "payment_intent.succeeded" etc.
  data: {
    object?: {
      id?: string;
      amount?: number;
      amount_received?: number;
      currency?: string;
      status?: string;
      last_payment_error?: { message?: string } | null;
      // charge.refunded fields — `id` here is the charge id (ch_*),
      // payment_intent is our gatewayOrderId (pi_*).
      payment_intent?: string;
      amount_refunded?: number;
      // charge.refunded includes the charge's refund list; each refund has its
      // own id (re_*) and individual amount — the correct per-refund anchor
      // (amount_refunded is cumulative and the charge id is constant).
      refunds?: { data?: Array<{ id?: string; amount?: number }> };
    };
  };
}

export interface HandleStripeEventResult {
  outcome:
    | "duplicate_ignored"
    | "credited"
    | "marked_failed"
    | "refund_reversed"
    | "no_matching_order"
    | "unknown_event"
    | "signature_invalid";
  webhookLogId: string;
  paymentOrderId?: string;
}

const GATEWAY: PaymentGateway = "STRIPE";

/**
 * Returns Stripe's event id from the payload. Unlike Razorpay,
 * Stripe always exposes `event.id` so this never needs a fallback.
 */
export function extractEventId(payload: StripeEvent): string {
  return payload.id ?? "missing_stripe_event_id";
}

async function findPaymentOrder(
  gatewayOrderId: string,
): Promise<PaymentOrder | null> {
  return prisma.paymentOrder.findUnique({
    where: {
      gateway_gatewayOrderId: {
        gateway: GATEWAY,
        gatewayOrderId,
      },
    },
  });
}

export async function handleStripeEvent(
  ctx: StripeWebhookContext,
): Promise<HandleStripeEventResult> {
  const eventId = extractEventId(ctx.payload);

  let webhookLogId: string;
  try {
    const created = await prisma.paymentWebhookLog.create({
      data: {
        gateway: GATEWAY,
        eventId: ctx.signatureStatus === "VALID" ? eventId : `invalid_${eventId}_${Date.now()}`,
        eventType: ctx.payload.type ?? "unknown",
        signatureStatus: ctx.signatureStatus,
        rawPayload: ctx.rawBody,
        duplicate: false,
      },
      select: { id: true },
    });
    webhookLogId = created.id;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const stamp = await prisma.paymentWebhookLog.create({
        data: {
          gateway: GATEWAY,
          eventId: `${eventId}_dup_${Date.now()}`,
          eventType: ctx.payload.type ?? "unknown",
          signatureStatus: ctx.signatureStatus,
          rawPayload: ctx.rawBody,
          duplicate: true,
        },
        select: { id: true },
      });
      return { outcome: "duplicate_ignored", webhookLogId: stamp.id };
    }
    throw err;
  }

  if (ctx.signatureStatus !== "VALID") {
    return { outcome: "signature_invalid", webhookLogId };
  }

  const intent = ctx.payload.data?.object;
  if (!intent?.id) {
    return { outcome: "unknown_event", webhookLogId };
  }

  // charge.refunded carries a Charge, not a PaymentIntent — the order
  // is keyed by payment_intent (our gatewayOrderId), not the charge id.
  // The charge id is the idempotency anchor for the reversal. Handled
  // before the generic lookup because the lookup key differs.
  if (ctx.payload.type === "charge.refunded") {
    const piId = intent.payment_intent;
    if (!piId) return { outcome: "unknown_event", webhookLogId };
    const refundedOrder = await findPaymentOrder(piId);
    if (!refundedOrder) {
      return { outcome: "no_matching_order", webhookLogId };
    }
    await prisma.paymentWebhookLog.update({
      where: { id: webhookLogId },
      data: { paymentOrderId: refundedOrder.id },
    });
    if (refundedOrder.status !== "SUCCEEDED") {
      return {
        outcome: "unknown_event",
        webhookLogId,
        paymentOrderId: refundedOrder.id,
      };
    }
    // Book EACH individual refund by its own refund id + individual amount —
    // never the charge id + cumulative amount_refunded, which collapses
    // multiple partial refunds into a single (first, smallest) reversal and
    // silently under-claws-back. Each reversal is idempotent on the refund id,
    // so re-processing this event (or a missed earlier one) converges to the
    // full clawback. Falls back to the charge-id + cumulative anchor only when
    // the payload omits the refund list (single full refund is then exact).
    const refunds = (intent.refunds?.data ?? []).filter(
      (r): r is { id: string; amount: number } =>
        typeof r?.id === "string" &&
        typeof r?.amount === "number" &&
        r.amount > 0,
    );
    if (refunds.length === 0) {
      await applyRefundReversal({
        order: refundedOrder,
        gateway: GATEWAY,
        gatewayRefundId: intent.id,
        refundedAmount: intent.amount_refunded ?? 0,
      });
    } else {
      for (const refund of refunds) {
        await applyRefundReversal({
          order: refundedOrder,
          gateway: GATEWAY,
          gatewayRefundId: refund.id,
          refundedAmount: refund.amount,
        });
      }
    }
    return {
      outcome: "refund_reversed",
      webhookLogId,
      paymentOrderId: refundedOrder.id,
    };
  }

  const order = await findPaymentOrder(intent.id);
  if (!order) {
    return { outcome: "no_matching_order", webhookLogId };
  }

  await prisma.paymentWebhookLog.update({
    where: { id: webhookLogId },
    data: { paymentOrderId: order.id },
  });

  if (ctx.payload.type === "payment_intent.succeeded") {
    if (intent.status !== "succeeded" || intent.amount_received !== order.amount ||
      typeof intent.currency !== "string" || intent.currency.toUpperCase() !== order.currency.toUpperCase()) {
      return { outcome: "unknown_event", webhookLogId, paymentOrderId: order.id };
    }
    return creditFromCapturedPayment({
      order,
      paymentIntentId: intent.id,
      webhookLogId,
    });
  }

  if (ctx.payload.type === "payment_intent.payment_failed") {
    return markOrderFailed({
      order,
      reason:
        intent.last_payment_error?.message ??
        "Stripe payment_intent.payment_failed (no description)",
      webhookLogId,
    });
  }

  return { outcome: "unknown_event", webhookLogId };
}

async function creditFromCapturedPayment(args: {
  order: PaymentOrder;
  paymentIntentId: string;
  webhookLogId: string;
}): Promise<HandleStripeEventResult> {
  const { order } = args;
  if (order.status === "SUCCEEDED") {
    await redeemCouponForPaymentOrder(order.id);
    return {
      outcome: "duplicate_ignored",
      webhookLogId: args.webhookLogId,
      paymentOrderId: order.id,
    };
  }
  assertCanTransitionStatus(order.status, "SUCCEEDED");

  await redeemCouponForPaymentOrder(order.id);

  const credit = await adjustWalletIdempotent({
    tenantId: order.tenantId,
    walletType: order.walletType as WalletType,
    actorUserId: order.createdByUserId,
    type: WalletTransactionType.CREDIT_ALLOCATION,
    direction: WalletTransactionDirection.CREDIT,
    amountCredits: order.walletCreditAmount ?? order.amount,
    reason: `Stripe recharge ${args.paymentIntentId}`,
    referenceType: "payment_order",
    referenceId: order.id,
    metadata: {
      paymentIntentId: args.paymentIntentId,
      gatewayOrderId: order.gatewayOrderId,
      currency: order.currency,
      paidAmount: order.amount,
      discountAmount: order.discountAmount,
      couponCode: order.couponCode,
    },
  });

  const updatedOrder = await prisma.paymentOrder.update({
    where: { id: order.id },
    data: {
      status: "SUCCEEDED",
      ledgerTransactionId: credit.transaction.id,
      paidAt: new Date(),
    },
  });

  try {
    await createInvoiceForPaymentOrder(updatedOrder);
  } catch (err) {
    console.warn(
      "[stripe-webhook] invoice creation failed (credit still booked):",
      (err as Error).message,
    );
  }

  // T-031: accrue the white-label partner's commission on this recharge.
  try {
    await accruePartnerCommission({
      customerTenantId: order.tenantId,
      sourceType: "RECHARGE",
      sourceId: order.id,
      amount: order.amount,
      currency: order.currency,
    });
  } catch (err) {
    console.warn(
      "[stripe-webhook] commission accrual failed (credit still booked):",
      (err as Error).message,
    );
  }
  // ADR-080: refer-and-earn for the business that referred this one.
  try {
    await accrueCustomerReferral({ customerTenantId: order.tenantId, sourceType: "RECHARGE", sourceId: order.id, amount: order.amount, currency: order.currency });
  } catch (err) {
    console.warn("[stripe-webhook] referral earning failed (credit still booked):", (err as Error).message);
  }

  return {
    outcome: "credited",
    webhookLogId: args.webhookLogId,
    paymentOrderId: order.id,
  };
}

async function markOrderFailed(args: {
  order: PaymentOrder;
  reason: string;
  webhookLogId: string;
}): Promise<HandleStripeEventResult> {
  if (args.order.status === "FAILED" || args.order.status === "SUCCEEDED") {
    return {
      outcome: "duplicate_ignored",
      webhookLogId: args.webhookLogId,
      paymentOrderId: args.order.id,
    };
  }
  assertCanTransitionStatus(args.order.status, "FAILED");
  await prisma.paymentOrder.update({
    where: { id: args.order.id },
    data: {
      status: "FAILED",
      failureReason: args.reason.slice(0, 500),
    },
  });
  await releaseCouponForPaymentOrder(
    args.order.id,
    `Stripe payment failed: ${args.reason}`,
  );
  return {
    outcome: "marked_failed",
    webhookLogId: args.webhookLogId,
    paymentOrderId: args.order.id,
  };
}
