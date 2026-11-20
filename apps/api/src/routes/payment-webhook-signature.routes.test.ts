import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express, { type Request } from "express";
import { Prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import razorpayRoutes from "./razorpay-webhook.routes";
import stripeRoutes from "./stripe-webhook.routes";

const mocks = vi.hoisted(() => ({
  createLog: vi.fn(), findLog: vi.fn(), updateLog: vi.fn(), claimLog: vi.fn(), findOrder: vi.fn(), updateOrder: vi.fn(), creditWallet: vi.fn(),
  razorpayEvent: vi.fn(), stripeEvent: vi.fn(), paidPlanLink: vi.fn(),
}));
vi.mock("@nexaflow/db", async importOriginal => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    paymentWebhookLog: { create: mocks.createLog, findUniqueOrThrow: mocks.findLog, update: mocks.updateLog, updateMany: mocks.claimLog },
    paymentOrder: { findUnique: mocks.findOrder, update: mocks.updateOrder },
  },
}));
vi.mock("../services/razorpayWebhook.service", () => ({ handleRazorpayEvent: mocks.razorpayEvent }));
vi.mock("../services/stripeWebhook.service", () => ({ handleStripeEvent: mocks.stripeEvent }));
vi.mock("../services/customerPlanCheckout.service", () => ({ handlePaidCustomerPlanLink: mocks.paidPlanLink }));
vi.mock("../services/wallet.service", () => ({ adjustWalletIdempotent: mocks.creditWallet }));
vi.mock("../services/invoice.service", () => ({ createInvoiceForPaymentOrder: vi.fn() }));
vi.mock("../services/partnerCommission.service", () => ({ accruePartnerCommission: vi.fn() }));
vi.mock("../services/customerReferral.service", () => ({ accrueCustomerReferral: vi.fn() }));
vi.mock("../services/partnerCoupon.service", () => ({ redeemCouponForPaymentOrder: vi.fn() }));

const secret = "test-fixture-secret";
const eventBody = '{ "event": "payment_link.paid", "payload": { "payment_link": { "entity": { "reference_id": "checkout", "id": "plink_fixture" } } } }';
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buffer) => {
    (req as Request & { rawBody?: Buffer }).rawBody = buffer;
  } }));
  app.use("/razorpay", razorpayRoutes);
  app.use("/stripe", stripeRoutes);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Payment webhook test server did not start.");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", secret);
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
  mocks.paidPlanLink.mockResolvedValue(false);
  mocks.razorpayEvent.mockResolvedValue({ outcome: "credited" });
  mocks.stripeEvent.mockResolvedValue({ outcome: "credited" });
});

afterEach(() => vi.unstubAllEnvs());

describe.each([
  { gateway: "razorpay", header: "x-razorpay-signature", handler: mocks.razorpayEvent },
  { gateway: "stripe", header: "stripe-signature", handler: mocks.stripeEvent },
])("$gateway payment webhook ingress", ({ gateway, header, handler }) => {
  function send(signature?: string, body = eventBody) {
    return fetch(`${base}/${gateway}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(signature ? { [header]: signature } : {}) },
      body,
    });
  }

  function sign(body: string) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signedPayload = gateway === "stripe" ? `${timestamp}.${body}` : body;
    const digest = createHmac("sha256", secret).update(signedPayload).digest("hex");
    return gateway === "stripe" ? `t=${timestamp},v1=${digest}` : digest;
  }

  it.each([undefined, "bad-signature"])("rejects a %s signature without logging or processing the body", async signature => {
    const response = await send(signature);
    expect(response.status).toBe(401);
    expect(mocks.createLog).not.toHaveBeenCalled();
    expect(mocks.paidPlanLink).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it("dispatches the exact signed body", async () => {
    const response = await send(sign(eventBody));

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledWith({ rawBody: eventBody, payload: JSON.parse(eventBody) });
  });

  it("retries a signed capture when recording settlement fails after wallet credit", async () => {
    const event = gateway === "stripe" ? {
      id: "evt_test", type: "payment_intent.succeeded",
      data: { object: { id: "pi_test", status: "succeeded", amount_received: 500, currency: "usd" } },
    } : {
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_test", order_id: "order_test", status: "captured", amount: 500, currency: "INR" } } },
    };
    const body = JSON.stringify(event);
    const actual = gateway === "stripe"
      ? (await vi.importActual<typeof import("../services/stripeWebhook.service")>("../services/stripeWebhook.service")).handleStripeEvent
      : (await vi.importActual<typeof import("../services/razorpayWebhook.service")>("../services/razorpayWebhook.service")).handleRazorpayEvent;
    handler.mockImplementation(actual);
    const uniqueConflict = new Prisma.PrismaClientKnownRequestError("duplicate webhook event", { code: "P2002", clientVersion: "test" });
    mocks.createLog.mockResolvedValueOnce({ id: "canonical-event" })
      .mockRejectedValueOnce(uniqueConflict).mockRejectedValueOnce(uniqueConflict).mockResolvedValueOnce({ id: "duplicate-event" });
    mocks.findLog.mockResolvedValueOnce({ id: "canonical-event", processingError: "Processing failed; awaiting provider retry." })
      .mockResolvedValueOnce({ id: "canonical-event", processingError: null });
    mocks.claimLog.mockResolvedValue({ count: 1 });
    const order = { id: "open-order", tenantId: "workspace", status: "PENDING", amount: 500, currency: gateway === "stripe" ? "USD" : "INR", idempotencyKey: "wallet-recharge" };
    mocks.findOrder.mockResolvedValue(order);
    mocks.updateOrder.mockRejectedValueOnce(new Error("temporary order write failure")).mockResolvedValueOnce({ ...order, status: "SUCCEEDED" });
    mocks.creditWallet.mockResolvedValueOnce({ transaction: { id: "existing-credit" }, idempotent: false })
      .mockResolvedValueOnce({ transaction: { id: "existing-credit" }, idempotent: true });

    const failed = await send(sign(body), body);
    expect(failed.status).toBe(503);
    expect(mocks.claimLog).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "canonical-event" }),
      data: expect.objectContaining({ processingError: "Processing failed; awaiting provider retry." }),
    }));

    const retried = await send(sign(body), body);
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({ data: { outcome: "credited", webhookLogId: "canonical-event" } });
    expect(mocks.claimLog).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "canonical-event" }),
      data: expect.objectContaining({ processingError: null }),
    }));

    const duplicate = await send(sign(body), body);
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject({ data: { outcome: "duplicate_ignored" } });
    expect(mocks.creditWallet).toHaveBeenCalledTimes(2);
    for (const [credit] of mocks.creditWallet.mock.calls) {
      expect(credit).toMatchObject({ tenantId: "workspace", referenceType: "payment_order", referenceId: "open-order" });
    }
    expect(mocks.updateOrder).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ ledgerTransactionId: "existing-credit" }) }));
  });
});

it("dispatches a verified paid Razorpay plan checkout before wallet processing", async () => {
  mocks.paidPlanLink.mockResolvedValue(true);
  const signature = createHmac("sha256", secret).update(eventBody).digest("hex");
  const response = await fetch(`${base}/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
    body: eventBody,
  });

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ data: { outcome: "plan_checkout_verified" } });
  expect(mocks.paidPlanLink).toHaveBeenCalledWith("checkout", "plink_fixture");
  expect(mocks.razorpayEvent).not.toHaveBeenCalled();
});
