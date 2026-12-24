// Phase 2c: payments in chat — vault credential resolution, payment-link
// request flow, and the poll-driven PAID transition.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  vaultFindMany: vi.fn(),
  findRun: vi.fn(),
  conversationFindFirst: vi.fn(),
  orderUpdate: vi.fn(),
  orderUpdateMany: vi.fn(),
  transaction: vi.fn(),
  findFlows: vi.fn(),
  createRuns: vi.fn(),
  resumeRuns: vi.fn(),
  findAudit: vi.fn(),
  createAudit: vi.fn(),
  decryptToken: vi.fn(),
  createLink: vi.fn(),
  getLink: vi.fn(),
  sendReply: vi.fn(),
  checkReply: vi.fn(),
  createOrder: vi.fn(),
  getOrder: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    secretVaultEntry: { findMany: mocks.vaultFindMany },
    flowRun: { findFirst: mocks.findRun },
    conversation: { findFirst: mocks.conversationFindFirst },
    order: { update: mocks.orderUpdate },
    auditLog: { findFirst: mocks.findAudit },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptToken: mocks.decryptToken, encryptToken: (value: string) => `v1:${value}` }));
vi.mock("./platformSettings.service", () => ({ getWebUrl: async () => "https://app.example.com" }));
vi.mock("../lib/razorpay", () => ({
  createRazorpayPaymentLink: mocks.createLink,
  getRazorpayPaymentLink: mocks.getLink,
}));
vi.mock("./conversationSend.service", () => ({
  checkConversationReplyEligibility: mocks.checkReply,
  sendConversationReply: mocks.sendReply,
}));
vi.mock("./order.service", () => ({
  createOrder: mocks.createOrder,
  getOrder: mocks.getOrder,
}));
vi.mock("./flow/flowTrigger.service", () => ({ MAX_RUNS_PER_EVENT: 5 }));

import {
  getTenantRazorpayCreds,
  requestPaymentInConversation,
  refreshPaymentStatus,
} from "./paymentInChat.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findRun.mockResolvedValue(null);
  mocks.vaultFindMany.mockResolvedValue([{ provider: "RAZORPAY",
    ciphertext: "v1:blob",
    metadata: JSON.stringify({ keyId: "rzp_test_123" }),
  }]);
  mocks.decryptToken.mockReturnValue("secret_xyz");
  mocks.conversationFindFirst.mockResolvedValue({
    id: "conv-1",
    contactId: "c-1",
    contact: { id: "c-1", name: "Asha", phoneNumber: "+919999988888" },
  });
  mocks.createOrder.mockResolvedValue({ id: "order-1", status: "PLACED" });
  mocks.createLink.mockResolvedValue({
    id: "plink_1",
    short_url: "https://rzp.io/l/abc",
    status: "created",
  });
  mocks.orderUpdate.mockResolvedValue({});
  mocks.sendReply.mockResolvedValue({ message: { id: "msg-1" } });
  mocks.checkReply.mockResolvedValue(undefined);
  mocks.orderUpdateMany.mockResolvedValue({ count: 1 });
  mocks.findAudit.mockResolvedValue(null);
  mocks.findFlows.mockResolvedValue([]);
  mocks.createRuns.mockResolvedValue({ count: 1 });
  mocks.resumeRuns.mockResolvedValue({ count: 0 });
  mocks.transaction.mockImplementation((run) => run({
    order: { updateMany: mocks.orderUpdateMany },
    chatbotFlow: { findMany: mocks.findFlows },
    flowRun: { createMany: mocks.createRuns, updateMany: mocks.resumeRuns },
    auditLog: { create: mocks.createAudit },
  }));
});

describe("getTenantRazorpayCreds", () => {
  it("resolves keyId from metadata and decrypts the secret", async () => {
    const creds = await getTenantRazorpayCreds("t1");
    expect(creds).toEqual({ keyId: "rzp_test_123", keySecret: "secret_xyz" });
    expect(mocks.vaultFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", scope: "CUSTOMER", provider: "RAZORPAY", status: "ACTIVE" },
    }));
  });

  it("uses the newest entry that has a key id", async () => {
    mocks.vaultFindMany.mockResolvedValue([
      { ciphertext: "v1:other", metadata: null }, { ciphertext: "v1:blob", metadata: JSON.stringify({ keyId: "rzp_live_9" }) },
    ]);
    expect((await getTenantRazorpayCreds("t1")).keyId).toBe("rzp_live_9");
    expect(mocks.decryptToken).toHaveBeenCalledWith("v1:blob");
  });

  it("400s with setup guidance when no vault entry exists", async () => {
    mocks.vaultFindMany.mockResolvedValue([]);
    await expect(getTenantRazorpayCreds("t1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("400s when the vault entry lacks a keyId", async () => {
    mocks.vaultFindMany.mockResolvedValue([{ provider: "RAZORPAY",
      ciphertext: "v1:blob",
      metadata: null,
    }]);
    await expect(getTenantRazorpayCreds("t1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});

describe("requestPaymentInConversation", () => {
  const args = {
    tenantId: "t1",
    conversationId: "conv-1",
    amount: 49900,
    description: "Haircut + styling",
    actorUserId: "u1",
  };

  it("creates the order, the link, and sends the reply with the URL", async () => {
    const result = await requestPaymentInConversation(args);

    expect(mocks.createOrder).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({
        contactId: "c-1",
        items: [
          expect.objectContaining({ unitPrice: 49900, quantity: 1 }),
        ],
      }),
    );
    expect(mocks.createLink).toHaveBeenCalledWith(
      expect.objectContaining({
        keyId: "rzp_test_123",
        amount: 49900,
        referenceId: "order-1",
        conversationId: "conv-1",
        customerContact: "+919999988888",
      }),
    );
    // Link id lands on the order for later reconciliation.
    expect(mocks.orderUpdate).toHaveBeenCalledWith({
      where: { id: "order-1", tenantId: "t1" },
      data: { paymentRef: "plink_1" },
    });
    // The reply body carries the pay URL and goes through the full pipeline.
    const replyArg = mocks.sendReply.mock.calls[0][0];
    expect(replyArg.body).toContain("https://rzp.io/l/abc");
    expect(replyArg.body).toContain("₹499.00");
    expect(result).toMatchObject({
      orderId: "order-1",
      paymentLinkId: "plink_1",
      paymentLinkUrl: "https://rzp.io/l/abc",
      messageId: "msg-1",
    });
  });

  it("rejects sub-minimum amounts", async () => {
    await expect(
      requestPaymentInConversation({ ...args, amount: 50 }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.createLink).not.toHaveBeenCalled();
  });

  it("closes the unused order and says so plainly when the gateway fails", async () => {
    mocks.createLink.mockRejectedValue(new Error("Razorpay /payment_links failed (401): key_secret"));
    await expect(requestPaymentInConversation(args)).rejects.toMatchObject({ statusCode: 502, message: expect.not.stringContaining("key_secret") });
    expect(mocks.orderUpdate).toHaveBeenCalledWith({ where: { id: "order-1", tenantId: "t1" }, data: { status: "CANCELLED" } });
    expect(mocks.sendReply).not.toHaveBeenCalled();
  });

  it("404s on a conversation outside the tenant", async () => {
    mocks.conversationFindFirst.mockResolvedValue(null);
    await expect(requestPaymentInConversation(args)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("checks reply eligibility before accessing the merchant or creating a payment request", async () => {
    mocks.checkReply.mockRejectedValueOnce(Object.assign(new Error("The reply window has expired."), { statusCode: 400 }));
    await expect(requestPaymentInConversation(args)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.checkReply).toHaveBeenCalledWith(args.tenantId, expect.objectContaining({ id: args.conversationId }));
    expect(mocks.vaultFindMany).not.toHaveBeenCalled();
    expect(mocks.createOrder).not.toHaveBeenCalled();
    expect(mocks.createLink).not.toHaveBeenCalled();
  });
});

describe("refreshPaymentStatus", () => {
  const args = { tenantId: "t1", conversationId: "conv-1", orderId: "order-1" };
  const order = {
    id: "order-1", contactId: "c-1", status: "PLACED", paymentRef: "plink_1", total: 49900, currency: "INR",
  };
  const payment = { status: "captured", amount: 49900, plink_id: "plink_1", payment_id: "pay_1" };
  const paidLink = {
    id: "plink_1", status: "paid", reference_id: "order-1", amount: 49900, amount_paid: 49900,
    currency: "INR", payments: [payment], notes: { nexaflow_conversation_id: "conv-1" },
  };

  beforeEach(() => {
    mocks.getOrder.mockResolvedValue(order);
    mocks.getLink.mockResolvedValue(paidLink);
  });

  it("reports a gateway that cannot be reached without changing the order", async () => {
    mocks.getLink.mockRejectedValue(new Error("timeout"));
    await expect(refreshPaymentStatus(args)).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  function useLiveKeys() {
    mocks.vaultFindMany.mockResolvedValue([{ provider: "RAZORPAY",
      ciphertext: "v1:blob", metadata: JSON.stringify({ keyId: "rzp_live_fixture" }),
    }]);
  }

  it("reconciles a fully captured live payment and durably queues its tenant's published flows in the same transaction", async () => {
    useLiveKeys();
    mocks.findFlows.mockResolvedValueOnce([{ id: "status-flow" }]).mockResolvedValueOnce([{ id: "payment-flow" }]);
    const result = await refreshPaymentStatus({ ...args, actorUserId: "user-1" });

    expect(mocks.orderUpdateMany).toHaveBeenCalledWith({
      where: { id: "order-1", tenantId: "t1", contactId: "c-1", status: "PLACED", paymentRef: "plink_1", total: 49900, currency: "INR" },
      data: { status: "PAID" },
    });
    expect(mocks.findFlows).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", isActive: true, isPublished: true, trigger: "payment_confirmed" },
    }));
    const { data } = mocks.createRuns.mock.calls[0][0];
    expect(data).toEqual([
      expect.objectContaining({ flowId: "status-flow", status: "WAITING" }),
      expect.objectContaining({ flowId: "payment-flow", status: "WAITING", tenantId: "t1", contactId: "c-1", conversationId: "conv-1", resumeAt: expect.any(Date) }),
    ]);
    expect(JSON.parse(data[1].context).payment).toEqual({
      provider: "razorpay", orderId: "order-1", linkId: "plink_1", amountMinor: 49900, currency: "INR",
    });
    expect(mocks.createAudit).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t1", userId: "user-1", resourceId: "order-1" }) });
    expect(result).toEqual({ orderId: "order-1", orderStatus: "PAID", linkStatus: "paid" });
  });

  it("cancels the order when a live link expires and queues payment-failed flows for that chat", async () => {
    useLiveKeys();
    mocks.getLink.mockResolvedValue({ ...paidLink, status: "expired", amount_paid: 0, payments: [] });
    // status flows, then payment_failed flows (no payment_confirmed lookup for a failure)
    mocks.findFlows.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "failed-flow" }]);
    const result = await refreshPaymentStatus(args);
    expect(mocks.orderUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "CANCELLED" } }));
    expect(mocks.findFlows).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", isActive: true, isPublished: true, trigger: "payment_failed" },
    }));
    const { data } = mocks.createRuns.mock.calls[0][0];
    expect(data).toEqual([expect.objectContaining({ flowId: "failed-flow", conversationId: "conv-1", tenantId: "t1" })]);
    expect(JSON.parse(data[0].context).payment.failureReason).toBe("expired");
    expect(result).toMatchObject({ orderStatus: "CANCELLED" });
  });

  it("does not queue a second flow when a concurrent refresh already won", async () => {
    useLiveKeys();
    mocks.orderUpdateMany.mockResolvedValue({ count: 0 });
    mocks.getOrder.mockResolvedValueOnce(order).mockResolvedValueOnce({ ...order, status: "PAID" });
    await expect(refreshPaymentStatus(args)).resolves.toMatchObject({ orderStatus: "PAID" });
    expect(mocks.findFlows).not.toHaveBeenCalled();
    expect(mocks.createRuns).not.toHaveBeenCalled();
  });

  it("recognizes an earlier link via the tenant's creation audit and rejects other conversations for that contact", async () => {
    useLiveKeys();
    mocks.getLink.mockResolvedValue({ ...paidLink, notes: null });
    mocks.findAudit.mockResolvedValue({ newValues: JSON.stringify({ paymentLinkId: "plink_1", conversationId: "conv-2" }) });
    await expect(refreshPaymentStatus(args)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.findAudit).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", action: "CREATE", resource: "payment_link", resourceId: "order-1" },
    }));
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("reconciles a test-key capture without dispatching a customer payment flow", async () => {
    await expect(refreshPaymentStatus(args)).resolves.toMatchObject({ orderStatus: "PAID" });
    expect(mocks.findFlows).toHaveBeenCalledTimes(1);
    expect(mocks.createRuns).not.toHaveBeenCalled();
  });

  it.each([
    { status: "created" },
    { status: "partially_paid", amount_paid: 100 },
    { payments: null },
    { payments: [{ ...payment, status: "authorized" }] },
    { payments: [{ ...payment, amount: 100 }] },
    { payments: [{ ...payment, plink_id: "plink_other" }] },
    { payments: [{ ...payment, amount: 24950 }, { ...payment, amount: 24950 }] },
  ])("leaves the order unchanged for incomplete provider evidence %j", async (override) => {
    mocks.getLink.mockResolvedValue({ ...paidLink, ...override });
    await expect(refreshPaymentStatus(args)).resolves.toMatchObject({ orderStatus: "PLACED" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([{ id: "plink_other" }, { reference_id: "other-order" }, { currency: "USD" }, { amount: 500 }])(
    "rejects provider details for another order %j", async (override) => {
      mocks.getLink.mockResolvedValue({ ...paidLink, ...override });
      await expect(refreshPaymentStatus(args)).rejects.toMatchObject({ statusCode: 409 });
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it("does not replay a payment on an order already marked paid manually", async () => {
    useLiveKeys();
    mocks.getOrder.mockResolvedValue({ ...order, status: "PAID" });
    await expect(refreshPaymentStatus(args)).resolves.toMatchObject({ orderStatus: "PAID" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("400s when the order has no payment link", async () => {
    mocks.getOrder.mockResolvedValue({
      id: "order-1",
      contactId: "c-1",
      status: "PLACED",
      paymentRef: null,
    });
    await expect(
      refreshPaymentStatus(args),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects another contact's order before touching the gateway", async () => {
    mocks.getOrder.mockResolvedValue({ id: "order-1", contactId: "other-contact", paymentRef: "plink_2" });
    await expect(refreshPaymentStatus({ ...args, actorRole: "AGENT", actorUserId: "agent-1" }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.conversationFindFirst).toHaveBeenCalledWith({
      where: { id: "conv-1", tenantId: "t1", agentId: "agent-1" },
      select: { contactId: true },
    });
    expect(mocks.getLink).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe("other gateways", () => {
  const cashfree = { id: "v1", provider: "CASHFREE", last4: "1234", ciphertext: "v1:blob", metadata: JSON.stringify({ chatPayments: true, default: true, keyId: "app", live: true }) };
  const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it("creates the link with the chosen gateway, not Razorpay", async () => {
    mocks.vaultFindMany.mockResolvedValue([cashfree]);
    const fetchMock = vi.fn().mockResolvedValue(answer({ link_url: "https://payments.cashfree.com/links/a" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestPaymentInConversation({ tenantId: "t1", conversationId: "conv-1", amount: 49900, description: "Haircut", actorUserId: "u1" });
    expect(result.paymentLinkId).toBe("cf_order-1");
    expect(mocks.createLink).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.cashfree.com/pg/links");
    vi.unstubAllGlobals();
  });

  it("refuses a currency the gateway can't take before making an order", async () => {
    mocks.vaultFindMany.mockResolvedValue([cashfree]);
    await expect(requestPaymentInConversation({ tenantId: "t1", conversationId: "conv-1", amount: 49900, currency: "USD", description: "Haircut", actorUserId: "u1" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.createOrder).not.toHaveBeenCalled();
  });
});
