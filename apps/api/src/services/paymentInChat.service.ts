// ============================================================================
// Payments in chat (Phase 2c — AiSensy/Interakt "collect payments on
// WhatsApp" parity).
//
// An agent (or bot) requests money inside a conversation. We:
//   1. resolve the TENANT's own gateway account from the Secret Vault
//      (Razorpay here, the others in chatPaymentGateways.service) — the
//      money settles in the tenant's account, never the platform's;
//   2. create a commerce Order row for the amount (the operator's audit
//      trail + the reconciliation anchor via reference_id);
//   3. create a payment link and deliver it as a normal
//      conversation reply — which routes through the full send pipeline
//      (opt-out, compliance, throttle, wallet debit);
//   4. later, read the link's status from the gateway and flip the
//      Order to PAID.
//
// Vault convention for RAZORPAY entries: the ciphertext is the KEY
// SECRET; the non-secret `metadata` JSON carries `{ "keyId": "rzp_..." }`.
// ============================================================================

import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken } from "../lib/tokenCrypto";
import {
  createRazorpayPaymentLink,
  getRazorpayPaymentLink,
  type RazorpayPaymentLink,
} from "../lib/razorpay";
import { checkConversationReplyEligibility, sendConversationReply } from "./conversationSend.service";
import { conversationAssignmentScope, type ChatAccess } from "./conversationAccess";
import { createOrder, getOrder, type OrderDetail } from "./order.service";
import { MAX_RUNS_PER_EVENT } from "./flow/flowTrigger.service";
import { paymentWaitMarker } from "./flow/paymentLinkNode";
import {
  activeChatGateway, assertGatewayCurrency, createGatewayLink, gatewayOfRef, getGatewayAccount, readGatewayLink, type ChatGateway,
} from "./chatPaymentGateways.service";

interface TenantRazorpayCreds {
  keyId: string;
  keySecret: string;
}

function razorpayKeyId(metadata: string | null): string | null {
  try {
    const keyId: unknown = metadata ? JSON.parse(metadata)?.keyId : null;
    return typeof keyId === "string" && keyId ? keyId : null;
  } catch {
    return null;
  }
}

/** The gateway's own words go to the log; people get something they can act on. */
function gatewayFailure(gateway: ChatGateway, error: unknown, message: string): ApiError {
  if (error instanceof ApiError) return error;
  console.error(`[payments] ${gateway} request failed:`, error instanceof Error ? error.message : "Unknown error");
  return new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, message);
}

/**
 * Resolve the tenant's own Razorpay credentials from the Secret Vault.
 * Throws a 400 with setup guidance when not configured.
 */
export async function getTenantRazorpayCreds(
  tenantId: string,
): Promise<TenantRazorpayCreds> {
  const entries = await prisma.secretVaultEntry.findMany({
    where: { tenantId, scope: "CUSTOMER", provider: "RAZORPAY", status: "ACTIVE" },
    orderBy: { updatedAt: "desc" },
    select: { ciphertext: true, metadata: true },
  });
  // The newest entry with a key id, the same one the Payments page shows.
  const entry = entries.find((row) => razorpayKeyId(row.metadata)) ?? entries[0];
  if (!entry) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "No payment gateway is connected. Open Payments and connect Razorpay, Cashfree, PhonePe, PayU or Stripe.",
    );
  }
  const keyId = razorpayKeyId(entry.metadata);
  if (!keyId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Your Razorpay key id is missing. Open Payments and connect Razorpay again.",
    );
  }
  const keySecret = decryptToken(entry.ciphertext);
  if (!keySecret) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Your saved Razorpay key could not be read. Open Payments and connect Razorpay again.",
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
      contact: { select: { id: true, name: true, phoneNumber: true, optedOut: true } },
    },
  });
  if (!conversation) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }

  await checkConversationReplyEligibility(args.tenantId, conversation);
  const gateway = await activeChatGateway(args.tenantId);
  assertGatewayCurrency(gateway, currency);
  // Read the keys before the order exists, so a missing account leaves nothing behind.
  const creds = gateway === "RAZORPAY" ? await getTenantRazorpayCreds(args.tenantId) : null;
  const account = gateway === "RAZORPAY" ? null : await getGatewayAccount(args.tenantId, gateway);

  // Order first: its id is the reference the gateway sends back, so even if
  // the message fails the operator sees an unpaid order they can retry.
  const order = await createOrder(args.tenantId, {
    contactId: conversation.contact.id,
    currency,
    note: `Payment request in chat: ${description}`,
    items: [{ title: description.slice(0, 200), unitPrice: args.amount, quantity: 1 }],
  });

  const link = await (account ? createGatewayLink(account, {
    orderId: order.id, conversationId: conversation.id, amount: args.amount, currency, description,
    customerName: conversation.contact.name || undefined, customerPhone: conversation.contact.phoneNumber || undefined,
  }).then(({ id, url }) => ({ id, short_url: url })) : createRazorpayPaymentLink({
    keyId: creds!.keyId,
    keySecret: creds!.keySecret,
    amount: args.amount,
    currency,
    description,
    referenceId: order.id,
    conversationId: conversation.id,
    customerName: conversation.contact.name || undefined,
    customerContact: conversation.contact.phoneNumber || undefined,
  })).catch(async (error: unknown) => {
    // No link was sent, so nobody can pay this order. Close it instead of leaving it open.
    await prisma.order.update({ where: { id: order.id, tenantId: args.tenantId }, data: { status: "CANCELLED" } })
      .catch((cancelError) => console.error("[payments] could not close the unused order", cancelError));
    throw gatewayFailure(gateway, error, "The payment link could not be made. Check your gateway under Payments, then try again.");
  });

  await prisma.order.update({
    where: { id: order.id, tenantId: args.tenantId },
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
    isHumanInboxReply: true,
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

function isFullyCaptured(link: RazorpayPaymentLink, total: number): boolean {
  if (total <= 0 || link.amount_paid !== total || !Array.isArray(link.payments)) return false;

  const ids = new Set<string>();
  let captured = 0;
  for (const payment of link.payments) {
    if (payment?.status !== "captured" || payment.plink_id !== link.id ||
        typeof payment.payment_id !== "string" || !payment.payment_id.startsWith("pay_") ||
        !Number.isSafeInteger(payment.amount) || payment.amount <= 0 || ids.has(payment.payment_id)) {
      return false;
    }
    ids.add(payment.payment_id);
    captured += payment.amount;
  }
  return captured === total;
}

async function getPaymentConversationId(tenantId: string, orderId: string, linkId: string, note: unknown): Promise<string | null> {
  // Earlier links have no conversation note. Their API creation audit binds the
  // exact link and the originating chat without guessing from a contact's threads.
  if (typeof note === "string" && note) return note;

  const audit = await prisma.auditLog.findFirst({
    where: { tenantId, action: "CREATE", resource: "payment_link", resourceId: orderId },
    select: { newValues: true },
    orderBy: { createdAt: "desc" },
  });
  if (!audit?.newValues) {
    // A chatbot's link has no audit row (no person sent it); its run knows the chat.
    const run = await prisma.flowRun.findFirst({
      where: { tenantId, conversationId: { not: null }, context: { contains: paymentWaitMarker(orderId) } }, select: { conversationId: true },
    });
    return run?.conversationId ?? null;
  }
  try {
    const values = JSON.parse(audit.newValues);
    return values?.paymentLinkId === linkId && typeof values.conversationId === "string"
      ? values.conversationId : null;
  } catch {
    return null;
  }
}

async function queueOrderFlows(
  tx: Prisma.TransactionClient,
  args: {
    tenantId: string;
    contactId: string;
    conversationId: string | null;
    order: OrderDetail;
    orderStatus: "PAID" | "CANCELLED";
    liveCapture: boolean;
    provider: string;
    /** A live-mode link that was cancelled or expired, tied to a chat. */
    liveFailure?: { reason: string };
  },
) {
  const { tenantId, contactId, conversationId, order, orderStatus, liveCapture, liveFailure } = args;
  // A chatbot waiting for this payment carries on now instead of at its deadline.
  await tx.flowRun.updateMany({
    where: { tenantId, contactId, status: "WAITING", context: { contains: paymentWaitMarker(order.id) } },
    data: { resumeAt: new Date() },
  });
  const scope = { tenantId, isActive: true };
  const select = { id: true };
  const limit = { take: MAX_RUNS_PER_EVENT, orderBy: { id: "asc" as const }, select };
  const statusFlows = await tx.chatbotFlow.findMany({ where: { ...scope, trigger: "order_status_changed" }, ...limit });
  const paymentFlows = liveCapture ? await tx.chatbotFlow.findMany({
    where: { ...scope, isPublished: true, trigger: "payment_confirmed" },
    ...limit,
  }) : [];
  const failedFlows = liveFailure ? await tx.chatbotFlow.findMany({
    where: { ...scope, isPublished: true, trigger: "payment_failed" },
    ...limit,
  }) : [];
  if (statusFlows.length === 0 && paymentFlows.length === 0 && failedFlows.length === 0) return;

  const orderContext = { id: order.id, status: orderStatus, previousStatus: order.status, totalMinor: order.total, currency: order.currency };
  const paymentContext = { provider: args.provider, orderId: order.id, linkId: order.paymentRef, amountMinor: order.total, currency: order.currency };
  const dueRun = { tenantId, contactId, status: "WAITING" as const, resumeAt: new Date() };
  await tx.flowRun.createMany({
    data: [
      ...statusFlows.map(({ id }) => ({ ...dueRun, flowId: id, context: JSON.stringify({ order: orderContext }) })),
      ...paymentFlows.map(({ id }) => ({
        ...dueRun, flowId: id, conversationId, context: JSON.stringify({ order: orderContext, payment: paymentContext }),
      })),
      ...failedFlows.map(({ id }) => ({
        ...dueRun, flowId: id, conversationId,
        context: JSON.stringify({ order: orderContext, payment: { ...paymentContext, failureReason: liveFailure?.reason } }),
      })),
    ],
  });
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
  chatAccess?: ChatAccess | null;
}): Promise<PaymentStatusResult> {
  const [conversation, order] = await Promise.all([
    prisma.conversation.findFirst({
      where: {
        id: args.conversationId,
        tenantId: args.tenantId,
        ...conversationAssignmentScope(args.actorRole, args.actorUserId, args.chatAccess),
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

  return syncPaymentLink({
    tenantId: args.tenantId,
    order,
    contactId: conversation.contactId,
    expectedConversationId: args.conversationId,
    actorUserId: args.actorUserId,
    source: "razorpay_refresh",
  }).catch((error: unknown) => {
    throw gatewayFailure(gatewayOfRef(order.paymentRef!) ?? "RAZORPAY", error, "The payment status could not be checked. Try again in a minute.");
  });
}

/** The link as its gateway reports it now, in one shape. */
async function readLink(tenantId: string, gateway: ChatGateway, order: OrderDetail) {
  if (gateway !== "RAZORPAY") {
    const account = await getGatewayAccount(tenantId, gateway);
    const link = await readGatewayLink(account, order.paymentRef!);
    return { ...link, live: account.live, conversationNote: link.conversationId as unknown, fullyPaid: link.amountPaid === order.total };
  }
  const creds = await getTenantRazorpayCreds(tenantId);
  const link = await getRazorpayPaymentLink({ keyId: creds.keyId, keySecret: creds.keySecret, paymentLinkId: order.paymentRef! });
  return {
    id: link.id, referenceId: link.reference_id, currency: link.currency, amount: link.amount, status: link.status,
    live: creds.keyId.startsWith("rzp_live_"), conversationNote: link.notes?.nexaflow_conversation_id, fullyPaid: isFullyCaptured(link, order.total),
  };
}

/**
 * Shared by the manual refresh and Razorpay's webhook (ADR-083): read the
 * link from Razorpay with the tenant's key (never trust a webhook body),
 * check it matches the order, move the order to PAID or CANCELLED once, and
 * queue order / payment flows in the same transaction.
 */
export async function syncPaymentLink(args: {
  tenantId: string;
  order: OrderDetail;
  contactId: string;
  /** Manual refresh: the chat it was asked from must be the link's chat. */
  expectedConversationId?: string;
  actorUserId?: string;
  source: "razorpay_refresh" | "razorpay_webhook" | "gateway_check";
}): Promise<PaymentStatusResult> {
  const { order } = args;
  if (!order.paymentRef) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This order has no payment link attached.");
  const gateway = gatewayOfRef(order.paymentRef) ?? "RAZORPAY";
  const link = await readLink(args.tenantId, gateway, order);

  if (link.id !== order.paymentRef || link.referenceId !== order.id || link.currency !== order.currency || link.amount !== order.total) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The payment link does not match the order.");
  }

  const conversationId = await getPaymentConversationId(args.tenantId, order.id, link.id, link.conversationNote);
  if (args.expectedConversationId && conversationId && conversationId !== args.expectedConversationId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Order not found for this conversation.");
  }

  const status = link.status === "paid" && (order.status === "PLACED" || order.status === "CONFIRMED") && link.fullyPaid
    ? "PAID"
    : (link.status === "cancelled" || link.status === "expired") && order.status === "PLACED" ? "CANCELLED" : null;
  let orderStatus = order.status;
  if (status) {
    const won = await prisma.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: {
          id: order.id, tenantId: args.tenantId, contactId: args.contactId,
          status: order.status as "PLACED" | "CONFIRMED", paymentRef: link.id,
          total: order.total, currency: order.currency,
        },
        data: { status },
      });
      if (claim.count === 0) return false;

      await queueOrderFlows(tx, {
        tenantId: args.tenantId, contactId: args.contactId, conversationId, order, orderStatus: status, provider: gateway.toLowerCase(),
        liveCapture: status === "PAID" && conversationId !== null && link.live,
        liveFailure: status === "CANCELLED" && conversationId !== null && link.live
          ? { reason: link.status } : undefined,
      });
      if (args.actorUserId) {
        await tx.auditLog.create({
          data: {
            tenantId: args.tenantId, userId: args.actorUserId, action: "UPDATE", resource: "payment_link", resourceId: order.id,
            oldValues: JSON.stringify({ orderStatus: order.status }),
            newValues: JSON.stringify({ orderStatus: status, paymentLinkId: link.id, source: args.source }),
          },
        });
      }
      return true;
    });
    orderStatus = won ? status : (await getOrder(args.tenantId, order.id)).status;
  }
  return { orderId: order.id, orderStatus, linkStatus: link.status };
}
