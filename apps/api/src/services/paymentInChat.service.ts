// ============================================================================
// Payments in chat (Phase 2c — AiSensy/Interakt "collect payments on
// WhatsApp" parity).
//
// An agent (or bot) requests money inside a conversation. We:
//   1. resolve the TENANT's own Razorpay credentials from the Secret
//      Vault (scope CUSTOMER, provider RAZORPAY) — the customer's money
//      settles in the tenant's Razorpay account, never the platform's;
//   2. create a commerce Order row for the amount (the operator's audit
//      trail + the reconciliation anchor via reference_id);
//   3. create a Razorpay Payment Link and deliver it as a normal
//      conversation reply — which routes through the full send pipeline
//      (opt-out, compliance, throttle, wallet debit);
//   4. later, refresh the link's status from Razorpay and flip the
//      Order to PAID.
//
// Vault convention for RAZORPAY entries: the ciphertext is the KEY
// SECRET; the non-secret `metadata` JSON carries `{ "keyId": "rzp_..." }`.
// ============================================================================

import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken } from "../lib/tokenCrypto";
import {
  createRazorpayPaymentLink,
  getRazorpayPaymentLink,
} from "../lib/razorpay";
import { sendConversationReply } from "./conversationSend.service";
import { conversationAssignmentScope } from "./conversationAccess";
import { createOrder, setOrderStatus, getOrder } from "./order.service";

interface TenantRazorpayCreds {
  keyId: string;
  keySecret: string;
}

/**
 * Resolve the tenant's own Razorpay credentials from the Secret Vault.
 * Throws a 400 with setup guidance when not configured.
 */
export async function getTenantRazorpayCreds(
  tenantId: string,
): Promise<TenantRazorpayCreds> {
  const entry = await prisma.secretVaultEntry.findFirst({
    where: {
      tenantId,
      provider: "RAZORPAY",
      status: "ACTIVE",
    },
    orderBy: { updatedAt: "desc" },
    select: { ciphertext: true, metadata: true },
  });
  if (!entry) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "No Razorpay account connected. Add your Razorpay key in Settings → Secret Vault (provider: Razorpay, secret: key secret, metadata: {\"keyId\": \"rzp_...\"}).",
    );
  }
  let keyId: string | null = null;
  try {
    const meta = entry.metadata ? JSON.parse(entry.metadata) : null;
    keyId = typeof meta?.keyId === "string" ? meta.keyId : null;
  } catch {
    keyId = null;
  }
  if (!keyId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Razorpay vault entry is missing the key id — set metadata {\"keyId\": \"rzp_...\"} on the secret.",
    );
  }
  const keySecret = decryptToken(entry.ciphertext);
  if (!keySecret) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Razorpay vault secret could not be decrypted — rotate the secret.",
    );
  }
  return { keyId, keySecret };
}

export interface PaymentRequestResult {
  orderId: string;
  paymentLinkId: string;
  paymentLinkUrl: string;
  messageId: string;
}

/**
 * Create a payment link for a conversation's contact and deliver it as a
 * WhatsApp reply. Amount is in the smallest currency unit.
 */
export async function requestPaymentInConversation(args: {
  tenantId: string;
  conversationId: string;
  amount: number;
  currency?: string;
  description: string;
  actorUserId?: string;
}): Promise<PaymentRequestResult> {
  if (!Number.isInteger(args.amount) || args.amount < 100) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Amount must be an integer in the smallest currency unit (min 100 = ₹1/$1).",
    );
  }
  const currency = (args.currency ?? "INR").toUpperCase();
  const description = args.description.trim();
  if (!description) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Description is required.");
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id: args.conversationId, tenantId: args.tenantId },
    include: {
      contact: { select: { id: true, name: true, phoneNumber: true } },
    },
  });
  if (!conversation) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }

  const creds = await getTenantRazorpayCreds(args.tenantId);

  // Order first: it's the reference_id Razorpay echoes back, so even if
  // the send fails the operator sees an unpaid order they can retry.
  const order = await createOrder(args.tenantId, {
    contactId: conversation.contact.id,
    currency,
    note: `Payment request in chat: ${description}`,
    items: [{ title: description.slice(0, 200), unitPrice: args.amount, quantity: 1 }],
  });

  const link = await createRazorpayPaymentLink({
    keyId: creds.keyId,
    keySecret: creds.keySecret,
    amount: args.amount,
    currency,
    description,
    referenceId: order.id,
    customerName: conversation.contact.name || undefined,
    customerContact: conversation.contact.phoneNumber || undefined,
  });

  await prisma.order.update({
    where: { id: order.id },
    data: { paymentRef: link.id },
  });

  const displayAmount = (args.amount / 100).toFixed(2);
  const body = `${description}\n\nAmount: ${currency === "INR" ? "₹" : `${currency} `}${displayAmount}\nPay securely here: ${link.short_url}`;

  // Full send pipeline: opt-out, compliance, throttle, wallet debit.
  const sent = await sendConversationReply({
    tenantId: args.tenantId,
    conversationId: conversation.id,
    body,
    actorUserId: args.actorUserId,
  });

  return {
    orderId: order.id,
    paymentLinkId: link.id,
    paymentLinkUrl: link.short_url,
    messageId: sent.message.id,
  };
}

export interface PaymentStatusResult {
  orderId: string;
  orderStatus: string;
  linkStatus: string;
}

/**
 * Poll Razorpay for the link's status and flip the Order to PAID when the
 * customer completed checkout. Tenant webhooks (their own Razorpay
 * account) can't hit our platform endpoint, so polling is the loop-closer.
 */
export async function refreshPaymentStatus(args: {
  tenantId: string;
  conversationId: string;
  orderId: string;
  actorUserId?: string;
  actorRole?: string;
}): Promise<PaymentStatusResult> {
  const [conversation, order] = await Promise.all([
    prisma.conversation.findFirst({
      where: {
        id: args.conversationId,
        tenantId: args.tenantId,
        ...conversationAssignmentScope(args.actorRole, args.actorUserId),
      },
      select: { contactId: true },
    }),
    getOrder(args.tenantId, args.orderId),
  ]);
  if (!conversation || conversation.contactId !== order.contactId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Order not found for this conversation.");
  }
  if (!order.paymentRef) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "This order has no payment link attached.",
    );
  }

  const creds = await getTenantRazorpayCreds(args.tenantId);
  const link = await getRazorpayPaymentLink({
    keyId: creds.keyId,
    keySecret: creds.keySecret,
    paymentLinkId: order.paymentRef,
  });

  let orderStatus = String(order.status);
  if (link.status === "paid" && orderStatus !== "PAID") {
    const updated = await setOrderStatus(
      args.tenantId,
      order.id,
      "PAID",
      order.paymentRef,
    );
    orderStatus = String(updated.status);
  } else if (link.status === "cancelled" && orderStatus === "PLACED") {
    const updated = await setOrderStatus(args.tenantId, order.id, "CANCELLED");
    orderStatus = String(updated.status);
  }

  return { orderId: order.id, orderStatus, linkStatus: link.status };
}
