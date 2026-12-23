import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@nexaflow/shared";
import type { FlowExecutionContext, FlowNode } from "./types";

const m = vi.hoisted(() => ({ order: vi.fn(), request: vi.fn(), refresh: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { order: { findFirst: m.order } } }));
vi.mock("../paymentInChat.service", () => ({ requestPaymentInConversation: m.request, refreshPaymentStatus: m.refresh }));

import { PAYMENT_WAIT_KEY, paymentAmountMinor, paymentLinkHandler, paymentWaitMarker } from "./paymentLinkNode";

const node: FlowNode = { id: "pay", type: "PAYMENT_LINK", config: { amount: "499", description: "Visit for {{who}}", timeoutMinutes: 60 }, branches: { paid: "thanks", unpaid: "remind" } };
const ctx: FlowExecutionContext = { tenantId: "t1", flowId: "f", runId: "r", contactId: "c1", conversationId: "v1", vars: { who: "Asha" } };
const waiting = { ...ctx, vars: { [PAYMENT_WAIT_KEY]: { nodeId: "pay", paymentOrderId: "o1" } } };

beforeEach(() => {
  vi.resetAllMocks();
  m.request.mockResolvedValue({ orderId: "o1", paymentLinkUrl: "https://rzp.io/x" });
  m.refresh.mockResolvedValue(undefined);
});

describe("PAYMENT_LINK flow step", () => {
  it("reads rupee amounts and refuses unusable ones", () => {
    expect(paymentAmountMinor("₹1,499.50", {})).toBe(149950);
    expect(paymentAmountMinor("{{fee}}", { fee: 200 })).toBe(20000);
    for (const bad of ["", "0", "-5", "abc", "500001", undefined]) expect(paymentAmountMinor(bad, {})).toBeNull();
  });

  it("sends the link and waits on the same step", async () => {
    const result = await paymentLinkHandler.run(node, ctx);
    expect(m.request).toHaveBeenCalledWith({ tenantId: "t1", conversationId: "v1", amount: 49900, description: "Visit for Asha" });
    expect(result.nextNodeId).toBe("pay");
    expect(result.waitUntil!.getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    // The payment service finds the waiting run by this exact text.
    expect(JSON.stringify(result.vars)).toContain(paymentWaitMarker("o1"));
  });

  it("follows Paid only when the order is paid", async () => {
    m.order.mockResolvedValue({ status: "PAID" });
    await expect(paymentLinkHandler.run(node, waiting)).resolves.toMatchObject({ nextNodeId: "thanks", vars: { [PAYMENT_WAIT_KEY]: null, paymentStatus: "paid" } });
    expect(m.request).not.toHaveBeenCalled();
    expect(m.order.mock.calls[0][0].where).toEqual({ id: "o1", tenantId: "t1" });
  });

  it("asks Razorpay once more at the deadline, then follows Not paid", async () => {
    m.order.mockResolvedValue({ status: "PLACED" });
    await expect(paymentLinkHandler.run(node, waiting)).resolves.toMatchObject({ nextNodeId: "remind", vars: { paymentStatus: "unpaid" } });
    expect(m.refresh).toHaveBeenCalledTimes(1);
    // A late payment must not wake this run at its next question.
    const moved = await paymentLinkHandler.run(node, waiting);
    expect(JSON.stringify({ ...waiting.vars, ...moved.vars })).not.toContain(paymentWaitMarker("o1"));
    m.order.mockResolvedValue({ status: "CANCELLED" });
    await expect(paymentLinkHandler.run(node, waiting)).resolves.toMatchObject({ nextNodeId: "remind" });
  });

  it("follows Not paid when no Razorpay account is connected", async () => {
    m.request.mockRejectedValue(new ApiError("BAD_REQUEST" as never, 400, "No Razorpay account connected."));
    await expect(paymentLinkHandler.run(node, ctx)).resolves.toMatchObject({ nextNodeId: "remind", trail: { error: "No Razorpay account connected." } });
  });
});
