// ============================================================================
// Razorpay webhook handler (Claude FINAL §4, slice 3)
//
// Lifecycle: webhook arrives → route verifies HMAC signature → service
// inserts PaymentWebhookLog (UNIQUE on gateway+eventId catches retries)
// → on payment.captured we transition the PaymentOrder from PENDING to
// SUCCEEDED and credit the wallet via adjustWalletIdempotent.
//
// Two layers of idempotency guard the customer's wallet from
// double-credits:
//   1. PaymentWebhookLog (gateway, eventId) UNIQUE — Razorpay retries
//      resume a failed attempt or skip a completed delivery.
//   2. WalletTransaction (referenceType, referenceId) UNIQUE — even if
//      a duplicate sneaks past layer 1 (e.g. two different event ids
//      pointing at the same order), the ledger refuses the second
//      write.
//
// The PaymentOrder state machine in paymentOrder.service.ts is the
// third defensive layer: a SUCCEEDED order rejects any further
// transition, so we can never roll back a real credit.
//
// Processing failures are retryable. The canonical event row keeps its
// processing state for provider retries and operator review.
// ============================================================================

import { accrueCustomerReferral } from "./customerReferral.service";
import {
  prisma,
  type PaymentGateway,
  type PaymentOrder,
} from "@nexaflow/db";
import {
  WalletTransactionDirection,
  WalletTransactionType,
  WalletType,
} from "@nexaflow/shared";
import { adjustWalletIdempotent } from "./wallet.service";
import { accruePartnerCommission } from "./partnerCommission.service";
import { assertCanTransitionStatus, AUTO_RECHARGE_ORDER_PREFIX } from "./paymentOrder.service";
import { processVerifiedPaymentWebhook } from "./paymentWebhookLog.service";
import { createInvoiceForPaymentOrder } from "./invoice.service";
import { applyRefundReversal } from "./refund.service";
import {
  redeemCouponForPaymentOrder,
  releaseCouponForPaymentOrder,
} from "./partnerCoupon.service";

export interface RazorpayWebhookContext {
  /** Raw HTTP body already verified by the webhook route. */
  rawBody: string;
  /** Already-parsed JSON payload. */
  payload: RazorpayEvent;
}

export interface RazorpayEvent {
  event: string; // "payment.captured", "payment.failed", "order.paid" ...
  payload: {
    payment?: {
      entity?: {
        id: string;
        order_id: string;
        amount: number;
        currency: string;
        status: string;
        error_description?: string | null;
      };
    };
    order?: {
      entity?: {
        id: string;
        amount: number;
        amount_paid?: number;
        status: string;
      };
    };
    refund?: {
      entity?: {
        id: string;
        payment_id: string;
        amount: number;
      };
    };
    payment_link?: { entity?: { id?: string; reference_id?: string } };
  };
}

export interface HandleRazorpayEventResult {
  /** What we did — for response body + logs. */
  outcome:
    | "duplicate_ignored"
    | "credited"
    | "marked_failed"
    | "refund_reversed"
    | "no_matching_order"
    | "unknown_event";
  /** PaymentWebhookLog id we wrote. Always set. */
  webhookLogId: string;
  paymentOrderId?: string;
}

const GATEWAY: PaymentGateway = "RAZORPAY";

/**
 * Pure helper — returns the Razorpay event id from the payload using
 * the same lookup the webhook handler uses. Exported for tests so the
 * idempotency mapping is locked down.
 *
 * Razorpay's webhook payload doesn't expose a top-level `id`; the
 * stable per-event identifier is the payment / order entity id under
 * `payload.*.entity.id`. We prefer payment.entity.id when present
 * (covers payment.captured + payment.failed) and fall back to order
 * id for order.paid.
 */
export function extractEventId(payload: RazorpayEvent): string | null {
  const paymentId = payload.payload.payment?.entity?.id;
  if (paymentId) return paymentId;
  const orderId = payload.payload.order?.entity?.id;
  if (orderId) return orderId;
  return null;
}

/**
 * Looks up our PaymentOrder by Razorpay's order id. Returns null when
 * no matching order — the webhook handler records the orphan and
 * acknowledges so Razorpay stops retrying.
 */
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

export async function handleRazorpayEvent(
  ctx: RazorpayWebhookContext,
): Promise<HandleRazorpayEventResult> {
  const entityId = extractEventId(ctx.payload);
  const eventName = ctx.payload.event ?? "unknown";

  // Idempotency key is per-EVENT (event type + entity id), NOT per-payment.
  // Two distinct events for one payment (e.g. payment.authorized then
  // payment.captured) must not share a key — otherwise the second event, often
  // the one that credits the wallet, would be dropped as a "duplicate" and the
  // customer would never be credited. Retries of the SAME event still collide
  // and dedupe; out-of-order/terminal events are handled by the PaymentOrder
  // state machine + wallet idempotency below, so this can never double-credit.
  const stableEventId = entityId
    ? `${eventName}:${entityId}`
    : `unparseable_${eventName}_${Buffer.from(ctx.rawBody)
        .slice(0, 32)
        .toString("hex")}`;

  return processVerifiedPaymentWebhook(
    { gateway: GATEWAY, eventId: stableEventId, eventType: eventName, rawPayload: ctx.rawBody },
    webhookLogId => processRazorpayEvent(ctx.payload, eventName, webhookLogId),
  );
}

async function processRazorpayEvent(
  payload: RazorpayEvent,
  eventName: string,
  webhookLogId: string,
): Promise<HandleRazorpayEventResult> {
  const paymentEntity = payload.payload.payment?.entity;
  if (!paymentEntity) {
    return { outcome: "unknown_event", webhookLogId };
  }

  const order = await findPaymentOrder(paymentEntity.order_id);
  if (!order) {
    // Most likely a webhook for an order created by some other system
    // (e.g. another service sharing the same Razorpay account). Record
    // it and move on.
    return { outcome: "no_matching_order", webhookLogId };
  }

  // Stamp the log row with the resolved order id so support can join.
  await prisma.paymentWebhookLog.update({
    where: { id: webhookLogId },
    data: { paymentOrderId: order.id },
  });

  if (eventName === "payment.captured" || eventName === "order.paid") {
    if (paymentEntity.status !== "captured" || paymentEntity.amount !== order.amount ||
      typeof paymentEntity.currency !== "string" || paymentEntity.currency.toUpperCase() !== order.currency.toUpperCase()) {
      return { outcome: "unknown_event", webhookLogId, paymentOrderId: order.id };
    }
    const outcome = await settleCapturedRazorpayOrder(order, paymentEntity.id);
    return { outcome, webhookLogId, paymentOrderId: order.id };
  }

  if (eventName === "payment.failed") {
    // Razorpay can follow a failed notice with late authorization and capture.
    // The recurring order stays pending and blocks a second charge meanwhile.
    if (order.idempotencyKey.startsWith(AUTO_RECHARGE_ORDER_PREFIX)) {
      return { outcome: "unknown_event", webhookLogId, paymentOrderId: order.id };
    }
    return markOrderFailed({
      order,
      reason:
        paymentEntity.error_description ??
        `Razorpay payment.failed (no description)`,
      webhookLogId,
    });
  }

  if (eventName === "refund.created" || eventName === "refund.processed") {
    const refund = payload.payload.refund?.entity;
    if (!refund) {
      return { outcome: "unknown_event", webhookLogId };
    }
    // Only reverse against a SUCCEEDED order — a refund on anything
    // else means we never credited, so there's nothing to claw back.
    if (order.status !== "SUCCEEDED") {
      return {
        outcome: "unknown_event",
        webhookLogId,
        paymentOrderId: order.id,
      };
    }
    await applyRefundReversal({
      order,
      gateway: GATEWAY,
      gatewayRefundId: refund.id,
      refundedAmount: refund.amount,
    });
    return {
      outcome: "refund_reversed",
      webhookLogId,
      paymentOrderId: order.id,
    };
  }

  return { outcome: "unknown_event", webhookLogId };
}

/** Settle a captured payment whose amount, currency and order were verified by the caller. */
export async function settleCapturedRazorpayOrder(order: PaymentOrder, paymentId: string): Promise<"credited" | "duplicate_ignored"> {
  // Already terminal — assertCanTransitionStatus would throw. Treat
  // as duplicate; the wallet was already credited on the first event.
  if (order.status === "SUCCEEDED") {
    // Repairs the narrow failure window where the order update committed but
    // the process died before the coupon lifecycle call completed.
    await redeemCouponForPaymentOrder(order.id);
    return "duplicate_ignored";
  }
  assertCanTransitionStatus(order.status, "SUCCEEDED");
  const autoRecharge = order.idempotencyKey.startsWith(AUTO_RECHARGE_ORDER_PREFIX);

  // Capture is verified, so the reserved discount is now consumed. This is
  // idempotent and deliberately happens before ledger credit: a retry can
  // safely resume crediting if the process stops after redemption.
  await redeemCouponForPaymentOrder(order.id);

  // Credit the wallet first; if this fails (network blip on the DB
  // transaction), we leave the order PENDING and let Razorpay retry.
  // adjustWalletIdempotent guarantees a second arrival of the same
  // referenceId is a no-op so we don't double-credit on retry.
  const credit = await adjustWalletIdempotent({
    tenantId: order.tenantId,
    walletType: order.walletType as WalletType,
    actorUserId: order.createdByUserId,
    type: autoRecharge ? WalletTransactionType.AUTO_RECHARGE : WalletTransactionType.CREDIT_ALLOCATION,
    direction: WalletTransactionDirection.CREDIT,
    amountCredits: order.walletCreditAmount ?? order.amount,
    reason: `Razorpay recharge ${paymentId}`,
    referenceType: "payment_order",
    referenceId: order.id,
    metadata: {
      paymentId,
      gatewayOrderId: order.gatewayOrderId,
      currency: order.currency,
      paidAmount: order.amount,
      discountAmount: order.discountAmount,
      couponCode: order.couponCode,
    },
  });

  const paidAt = new Date();
  const updatedOrder = await prisma.paymentOrder.update({
    where: { id: order.id },
    data: {
      status: "SUCCEEDED",
      ledgerTransactionId: credit.transaction.id,
      paidAt,
    },
  });

  // Auto-generate the customer's invoice. Idempotent — a retried
  // webhook lands on the existing row instead of creating a duplicate.
  // Wrapped in try/catch so an invoice-side hiccup never blocks the
  // wallet credit (the credit is what matters; invoice can be
  // recovered by the wallet reconciliation worker).
  try {
    await createInvoiceForPaymentOrder(updatedOrder);
  } catch (err) {
    console.warn(
      "[razorpay-webhook] invoice creation failed (credit still booked):",
      (err as Error).message,
    );
  }

  // Automatic top-ups preserve the prior fee and referral behavior.
  if (autoRecharge) return "credited";

  // T-031: accrue the white-label partner's commission on this recharge.
  // Best-effort + idempotent on the order id — never blocks the credit.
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
      "[razorpay-webhook] commission accrual failed (credit still booked):",
      (err as Error).message,
    );
  }
  // ADR-080: refer-and-earn for the business that referred this one.
  // Best-effort + idempotent on the order id.
  try {
    await accrueCustomerReferral({ customerTenantId: order.tenantId, sourceType: "RECHARGE", sourceId: order.id, amount: order.amount, currency: order.currency });
  } catch (err) {
    console.warn("[razorpay-webhook] referral earning failed (credit still booked):", (err as Error).message);
  }

  return "credited";
}

async function markOrderFailed(args: {
  order: PaymentOrder;
  reason: string;
  webhookLogId: string;
}): Promise<HandleRazorpayEventResult> {
  if (args.order.status === "FAILED" || args.order.status === "SUCCEEDED") {
    // Terminal — nothing to do.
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
    `Razorpay payment failed: ${args.reason}`,
  );
  return {
    outcome: "marked_failed",
    webhookLogId: args.webhookLogId,
    paymentOrderId: args.order.id,
  };
}
