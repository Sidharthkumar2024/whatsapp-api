import { prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { interpolate } from "./interpolate";
import { FlowRuntimeError, type FlowExecutionContext, type FlowNode, type NodeHandler, type NodeRunResult } from "./types";

/**
 * PAYMENT_LINK — send a Razorpay link from the business's own account and hold
 * the bot until it is paid (ADR-111). The run waits on this step; a payment,
 * cancellation or expiry makes it due at once (paymentInChat.service), and the
 * deadline does otherwise. The step then runs again and reads the order, so the
 * outcome always comes from the database, never from the chat.
 */
// Only the wait record may hold `paymentOrderId`: a late payment must not wake a run that has moved on.
export const PAYMENT_WAIT_KEY = "__paymentLink";
export const paymentWaitMarker = (orderId: string) => `"paymentOrderId":"${orderId}"`;

const DEFAULT_WAIT_MINUTES = 1440;
const MAX_WAIT_MINUTES = 7 * 1440;
const MAX_AMOUNT = 500_000;

interface PaymentWait { nodeId: string; paymentOrderId: string }

export function paymentAmountMinor(value: unknown, vars: Record<string, unknown>): number | null {
  const amount = Number(interpolate(String(value ?? ""), vars).replace(/[₹,\s]/g, ""));
  return Number.isFinite(amount) && amount >= 1 && amount <= MAX_AMOUNT ? Math.round(amount * 100) : null;
}

function finish(node: FlowNode, paid: boolean, orderId: string | null, detail: Record<string, unknown> = {}): NodeRunResult {
  return {
    nextNodeId: (paid ? node.branches?.paid ?? node.next : node.branches?.unpaid) ?? null,
    vars: { [PAYMENT_WAIT_KEY]: null, paymentStatus: paid ? "paid" : "unpaid", ...(orderId ? { paymentReference: orderId } : {}) },
    trail: { payment: paid ? "paid" : "unpaid", ...detail },
  };
}

async function readOutcome(node: FlowNode, ctx: FlowExecutionContext, orderId: string): Promise<NodeRunResult> {
  const status = async () => (await prisma.order.findFirst({ where: { id: orderId, tenantId: ctx.tenantId }, select: { status: true } }))?.status;
  let current = await status();
  if ((current === "PLACED" || current === "CONFIRMED") && ctx.conversationId) {
    // Ask Razorpay once more: the business may not have set up its webhook.
    const { refreshPaymentStatus } = await import("../paymentInChat.service");
    await refreshPaymentStatus({ tenantId: ctx.tenantId, conversationId: ctx.conversationId, orderId })
      .catch((error) => console.warn("[flow] payment status check failed:", error instanceof Error ? error.message : "Unknown error"));
    current = await status();
  }
  return finish(node, current !== undefined && ["PAID", "PACKED", "SHIPPED", "DELIVERED"].includes(current), orderId, { orderStatus: current ?? "missing" });
}

export const paymentLinkHandler: NodeHandler = {
  type: "PAYMENT_LINK",
  label: "Collect payment",
  async run(node, ctx) {
    const waiting = ctx.vars[PAYMENT_WAIT_KEY] as PaymentWait | null | undefined;
    if (waiting?.nodeId === node.id && waiting.paymentOrderId) return readOutcome(node, ctx, waiting.paymentOrderId);

    const amount = paymentAmountMinor(node.config.amount, ctx.vars);
    const description = interpolate(String(node.config.description ?? ""), ctx.vars).trim().slice(0, 200);
    if (amount === null || !description) throw new FlowRuntimeError("Enter an amount from ₹1 to ₹5,00,000 and what the payment is for.", node.id);
    if (!ctx.conversationId) return finish(node, false, null, { skipped: "no conversation" });

    const { requestPaymentInConversation } = await import("../paymentInChat.service");
    try {
      const request = await requestPaymentInConversation({ tenantId: ctx.tenantId, conversationId: ctx.conversationId, amount, description });
      const minutes = Math.min(MAX_WAIT_MINUTES, Math.max(5, Number(node.config.timeoutMinutes) || DEFAULT_WAIT_MINUTES));
      return {
        nextNodeId: node.id,
        waitUntil: new Date(Date.now() + minutes * 60_000),
        vars: {
          [PAYMENT_WAIT_KEY]: { nodeId: node.id, paymentOrderId: request.orderId } satisfies PaymentWait,
          paymentReference: request.orderId, paymentLink: request.paymentLinkUrl,
        },
        trail: { sent: true, orderId: request.orderId },
      };
    } catch (error) {
      if (error instanceof ApiError) return finish(node, false, null, { error: error.message });
      throw error;
    }
  },
};
