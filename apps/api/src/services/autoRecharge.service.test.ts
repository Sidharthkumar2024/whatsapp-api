import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findWallets: vi.fn(),
  updateWallet: vi.fn(),
  claimWallet: vi.fn(),
  creditWallet: vi.fn(),
  issueInvoice: vi.fn(),
  findOrders: vi.fn(),
  findOrder: vi.fn(),
  findOrderById: vi.fn(),
  updateOrders: vi.fn(),
  createOrder: vi.fn(),
  orderLock: vi.fn(),
  runTransaction: vi.fn(),
  settleRazorpayOrder: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: {
  wallet: { findMany: mocks.findWallets, update: mocks.updateWallet, updateMany: mocks.claimWallet },
  paymentOrder: { findMany: mocks.findOrders, findFirst: mocks.findOrder, findUnique: mocks.findOrderById, updateMany: mocks.updateOrders },
  $transaction: mocks.runTransaction,
} }));
vi.mock("../lib/queue", () => ({ getQueueConnection: vi.fn(), getWalletReconciliationQueue: vi.fn(), trackWorker: vi.fn() }));
vi.mock("./wallet.service", () => ({ adjustWalletIdempotent: mocks.creditWallet }));
vi.mock("./invoice.service", () => ({ createInvoiceForAutoRecharge: mocks.issueInvoice }));
vi.mock("./paymentOrder.service", () => ({ AUTO_RECHARGE_ORDER_PREFIX: "auto-recharge:" }));
vi.mock("./razorpayWebhook.service", () => ({ settleCapturedRazorpayOrder: mocks.settleRazorpayOrder }));

import { scanAutoRecharge } from "./autoRecharge.service";
import { walletPaymentMethodBinding } from "./walletPaymentMethod.service";

const wallet = {
  id: "wallet_1", tenantId: "tenant_1", balanceCredits: 100, lowBalanceThreshold: 200,
  autoRechargeAmountCredits: 300, autoRechargePaymentProvider: "stripe",
  autoRechargePaymentMethodToken: "pm_fixture", autoRechargeCustomerId: "cus_fixture",
  autoRechargeBillingEmail: null, autoRechargeBillingContact: null,
};
const verifiedWallet = { ...wallet, autoRechargePaymentMethodBinding: walletPaymentMethodBinding(wallet) };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_fixture");
  vi.stubEnv("RAZORPAY_KEY_ID", "");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "");
  mocks.findWallets.mockResolvedValue([verifiedWallet]);
  mocks.claimWallet.mockResolvedValue({ count: 1 });
  mocks.creditWallet.mockResolvedValue({ transaction: { id: "ledger_1" } });
});

describe("Razorpay automatic charges", () => {
  const order = {
    id: "payment_order_1", tenantId: "tenant_1", walletId: "wallet_1", gateway: "RAZORPAY",
    gatewayOrderId: "order_Fixture", status: "PENDING", amount: 30000, walletCreditAmount: 300,
    currency: "INR", createdAt: new Date(),
  };
  const payment = { id: "pay_Fixture", order_id: "order_Fixture", amount: 30000, currency: "INR", status: "captured" };

  beforeEach(() => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_fixture");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "fixture");
    const razorpayWallet = {
      ...wallet, autoRechargePaymentProvider: "razorpay", autoRechargePaymentMethodToken: "token_fixture",
      autoRechargeCustomerId: "cust_fixture", autoRechargeBillingEmail: "billing@example.test", autoRechargeBillingContact: "+910000000000",
    };
    mocks.findWallets.mockResolvedValue([{ ...razorpayWallet, autoRechargePaymentMethodBinding: walletPaymentMethodBinding(razorpayWallet) }]);
    mocks.findOrders.mockResolvedValue([]);
    mocks.findOrderById.mockResolvedValue(order);
    mocks.updateOrders.mockResolvedValue({ count: 1 });
    mocks.createOrder.mockResolvedValue(order);
    mocks.runTransaction.mockImplementation(async callback => callback({
      $executeRaw: mocks.orderLock,
      paymentOrder: { findFirst: mocks.findOrder, create: mocks.createOrder },
    }));
  });

  it("persists the pending order before charging and settles a matching captured payment once", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "order_Fixture" }))
      .mockImplementationOnce(async () => {
        expect(mocks.createOrder).toHaveBeenCalledWith({ data: expect.objectContaining({
          gatewayOrderId: "order_Fixture", status: "PENDING", amount: 30000, walletCreditAmount: 300,
        }) });
        return Response.json({ razorpay_payment_id: "pay_Fixture" });
      })
      .mockResolvedValueOnce(Response.json({ items: [payment] }));
    vi.stubGlobal("fetch", fetch);

    expect(await scanAutoRecharge()).toMatchObject({ succeeded: 1, failed: 0 });

    expect(mocks.settleRazorpayOrder.mock.calls).toEqual([[order, "pay_Fixture"]]);
    expect(mocks.creditWallet).not.toHaveBeenCalled();
    expect(mocks.issueInvoice).not.toHaveBeenCalled();
  });

  it("keeps earlier authorization pending, skips a second charge and settles a later capture", async () => {
    mocks.findOrders.mockResolvedValue([order]);
    mocks.findOrder.mockResolvedValue({ id: order.id });
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [{ ...payment, status: "authorized" }] }))
      .mockResolvedValueOnce(Response.json({ items: [payment] }));
    vi.stubGlobal("fetch", fetch);

    expect(await scanAutoRecharge()).toMatchObject({ succeeded: 0, failed: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(mocks.settleRazorpayOrder).not.toHaveBeenCalled();
    expect(mocks.updateOrders).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));

    mocks.findWallets.mockResolvedValue([]);
    await scanAutoRecharge();
    expect(mocks.settleRazorpayOrder.mock.calls).toEqual([[order, "pay_Fixture"]]);
    expect(fetch.mock.calls.every(([url]) => url.endsWith("/orders/order_Fixture/payments"))).toBe(true);
  });

  it("does not settle a capture with a mismatched amount, currency or order", async () => {
    mocks.findOrders.mockResolvedValue([order]);
    mocks.findWallets.mockResolvedValue([]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ items: [
      { ...payment, amount: 29000 }, { ...payment, currency: "USD" }, { ...payment, order_id: "order_other" },
    ] })));

    await scanAutoRecharge();

    expect(mocks.settleRazorpayOrder).not.toHaveBeenCalled();
    expect(mocks.issueInvoice).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("automatic wallet recharge invoices", () => {
  it("does not charge an unverified or replaced payment method", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    mocks.findWallets.mockResolvedValue([
      { ...verifiedWallet, autoRechargePaymentMethodBinding: null },
      { ...verifiedWallet, autoRechargePaymentMethodToken: "pm_replaced" },
      { ...verifiedWallet, tenantId: "tenant_other" },
    ]);

    expect(await scanAutoRecharge()).toMatchObject({ succeeded: 0, failed: 3 });
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.claimWallet).not.toHaveBeenCalled();
  });

  it("skips a wallet claimed by a concurrent worker", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    mocks.claimWallet.mockResolvedValue({ count: 0 });

    expect(await scanAutoRecharge()).toMatchObject({ attempted: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("records confirmed Stripe purchase details on the wallet credit and issues its invoice", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ id: "pi_fixture", status: "succeeded", amount_received: 30000, currency: "usd" })));

    expect(await scanAutoRecharge()).toMatchObject({ succeeded: 1, failed: 0 });

    expect(mocks.creditWallet).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant_1", amountCredits: 300, referenceType: "AutoRecharge", referenceId: "pi_fixture",
      metadata: { autoRechargeInvoice: { amount: 30000, currency: "USD", provider: "stripe" } },
    }));
    expect(mocks.issueInvoice.mock.calls).toEqual([["tenant_1", "ledger_1"]]);
    expect(mocks.creditWallet.mock.invocationCallOrder[0]).toBeLessThan(mocks.issueInvoice.mock.invocationCallOrder[0]);
  });

  it.each([
    { status: "requires_capture", amount_received: 0, currency: "usd" },
    { status: "succeeded", amount_received: 29000, currency: "usd" },
    { status: "succeeded", amount_received: 30000, currency: "inr" },
  ])("does not credit or invoice an unverified Stripe payment (%j)", async (payment) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ id: "pi_fixture", ...payment })));

    expect(await scanAutoRecharge()).toMatchObject({ succeeded: 0, failed: 1 });

    expect(mocks.creditWallet).not.toHaveBeenCalled();
    expect(mocks.issueInvoice).not.toHaveBeenCalled();
  });

  it("does not mark a confirmed payment failed when asynchronous invoice recovery is needed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ id: "pi_fixture", status: "succeeded", amount_received: 30000, currency: "usd" })));
    mocks.issueInvoice.mockRejectedValue(new Error("Invoice temporarily unavailable"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(await scanAutoRecharge()).toMatchObject({ succeeded: 1, failed: 0 });

    expect(mocks.creditWallet).toHaveBeenCalledWith(expect.objectContaining({
      metadata: { autoRechargeInvoice: { amount: 30000, currency: "USD", provider: "stripe" } },
    }));
  });
});
