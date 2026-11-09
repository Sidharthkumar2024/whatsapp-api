// Phase 2c: payments in chat — vault credential resolution, payment-link
// request flow, and the poll-driven PAID transition.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  vaultFindFirst: vi.fn(),
  conversationFindFirst: vi.fn(),
  orderUpdate: vi.fn(),
  decryptToken: vi.fn(),
  createLink: vi.fn(),
  getLink: vi.fn(),
  sendReply: vi.fn(),
  createOrder: vi.fn(),
  setOrderStatus: vi.fn(),
  getOrder: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    secretVaultEntry: { findFirst: mocks.vaultFindFirst },
    conversation: { findFirst: mocks.conversationFindFirst },
    order: { update: mocks.orderUpdate },
  },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptToken: mocks.decryptToken }));
vi.mock("../lib/razorpay", () => ({
  createRazorpayPaymentLink: mocks.createLink,
  getRazorpayPaymentLink: mocks.getLink,
}));
vi.mock("./conversationSend.service", () => ({
  sendConversationReply: mocks.sendReply,
}));
vi.mock("./order.service", () => ({
  createOrder: mocks.createOrder,
  setOrderStatus: mocks.setOrderStatus,
  getOrder: mocks.getOrder,
}));

import {
  getTenantRazorpayCreds,
  requestPaymentInConversation,
  refreshPaymentStatus,
} from "./paymentInChat.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.vaultFindFirst.mockResolvedValue({
    ciphertext: "v1:blob",
    metadata: JSON.stringify({ keyId: "rzp_test_123" }),
  });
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
});

describe("getTenantRazorpayCreds", () => {
  it("resolves keyId from metadata and decrypts the secret", async () => {
    const creds = await getTenantRazorpayCreds("t1");
    expect(creds).toEqual({ keyId: "rzp_test_123", keySecret: "secret_xyz" });
  });

  it("400s with setup guidance when no vault entry exists", async () => {
    mocks.vaultFindFirst.mockResolvedValue(null);
    await expect(getTenantRazorpayCreds("t1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("400s when the vault entry lacks a keyId", async () => {
    mocks.vaultFindFirst.mockResolvedValue({
      ciphertext: "v1:blob",
      metadata: null,
    });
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
        customerContact: "+919999988888",
      }),
    );
    // Link id lands on the order for later reconciliation.
    expect(mocks.orderUpdate).toHaveBeenCalledWith({
      where: { id: "order-1" },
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

  it("404s on a conversation outside the tenant", async () => {
    mocks.conversationFindFirst.mockResolvedValue(null);
    await expect(requestPaymentInConversation(args)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("refreshPaymentStatus", () => {
  const args = { tenantId: "t1", conversationId: "conv-1", orderId: "order-1" };

  it("flips the order to PAID when Razorpay reports paid", async () => {
    mocks.getOrder.mockResolvedValue({
      id: "order-1",
      contactId: "c-1",
      status: "PLACED",
      paymentRef: "plink_1",
    });
    mocks.getLink.mockResolvedValue({ id: "plink_1", status: "paid" });
    mocks.setOrderStatus.mockResolvedValue({ id: "order-1", status: "PAID" });

    const result = await refreshPaymentStatus(args);

    expect(mocks.setOrderStatus).toHaveBeenCalledWith(
      "t1",
      "order-1",
      "PAID",
      "plink_1",
    );
    expect(result).toEqual({
      orderId: "order-1",
      orderStatus: "PAID",
      linkStatus: "paid",
    });
  });

  it("leaves the order untouched while the link is pending", async () => {
    mocks.getOrder.mockResolvedValue({
      id: "order-1",
      contactId: "c-1",
      status: "PLACED",
      paymentRef: "plink_1",
    });
    mocks.getLink.mockResolvedValue({ id: "plink_1", status: "created" });

    const result = await refreshPaymentStatus(args);

    expect(mocks.setOrderStatus).not.toHaveBeenCalled();
    expect(result.orderStatus).toBe("PLACED");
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
    expect(mocks.setOrderStatus).not.toHaveBeenCalled();
  });
});
