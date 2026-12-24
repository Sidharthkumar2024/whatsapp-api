import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import customerWallets from "./customer-wallets.routes";
import { walletPaymentMethodBinding } from "../services/walletPaymentMethod.service";

const mocks = vi.hoisted(() => ({
  getWallet: vi.fn(), updateWallet: vi.fn(), getStripeSetup: vi.fn(), createStripeSetup: vi.fn(), createStripeCustomer: vi.fn(),
  getRazorpayPayment: vi.fn(), getRazorpayOrder: vi.fn(), createRazorpayOrder: vi.fn(), createRazorpayCustomer: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: {
  tenant: { findUnique: async () => null, findUniqueOrThrow: async () => ({ name: "Fixture workspace" }) },
  user: { findUnique: async () => ({ email: "billing@example.test", name: "Operator" }) },
  wallet: { findUnique: async () => null },
} }));
vi.mock("../services/aiCredits.service", () => ({ aiCreditsEnabled: async () => false, ensureMonthlyAiCredits: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: vi.fn() }));
vi.mock("../services/paymentOrder.service", () => ({}));
vi.mock("../services/partnerCoupon.service", () => ({}));
vi.mock("../services/rechargeRequest.service", () => ({}));
vi.mock("../services/invoice.service", () => ({}));
vi.mock("../services/walletUsage.service", () => ({}));
vi.mock("../services/wallet.service", () => ({ ensureWallet: mocks.getWallet, updateWalletSettings: mocks.updateWallet }));
vi.mock("../lib/stripe", () => ({
  isStripeConfigured: () => true, getStripeSetupIntent: mocks.getStripeSetup,
  createStripeSetupIntent: mocks.createStripeSetup, createStripeCustomer: mocks.createStripeCustomer,
}));
vi.mock("../lib/razorpay", () => ({
  isRazorpayConfigured: () => true, getRazorpayOrder: mocks.getRazorpayOrder, getRazorpayPayment: mocks.getRazorpayPayment,
  createRazorpayOrder: mocks.createRazorpayOrder, createRazorpayCustomer: mocks.createRazorpayCustomer,
}));

const wallet = {
  id: "wallet_here", tenantId: "tenant_here", autoRechargeEnabled: false, autoRechargeAmountCredits: 500,
  autoRechargePaymentProvider: null, autoRechargeCustomerId: null, autoRechargePaymentMethodToken: null,
  autoRechargePaymentMethodBinding: null,
};
const stripe = {
  id: "seti_here", status: "succeeded", customer: "cus_here", payment_method: "pm_here",
  metadata: { purpose: "payment_method_auth", tenantId: wallet.tenantId, walletId: wallet.id, customerId: "cus_here" },
};
const razorpay = {
  id: "pay_here", status: "authorized", order_id: "order_here", customer_id: "cust_here", token_id: "token_here",
  amount: 100, currency: "INR",
};
const authOrder = {
  id: "order_here", amount: 100, currency: "INR",
  notes: { purpose: "payment_method_auth", tenantId: wallet.tenantId, walletId: wallet.id, customerId: razorpay.customer_id },
};

let api: string;
let server: Server;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { userId: "fixture-user", userRole: UserRole.BUSINESS_ADMIN, tenantId: wallet.tenantId });
    next();
  });
  app.use(customerWallets);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ failure: true });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Wallet API fixture did not start.");
  api = `http://127.0.0.1:${address.port}`;
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getWallet.mockResolvedValue(wallet);
  mocks.updateWallet.mockImplementation(async patch => ({ ...wallet, ...patch }));
  mocks.getStripeSetup.mockResolvedValue(stripe);
  mocks.getRazorpayPayment.mockResolvedValue(razorpay);
  mocks.getRazorpayOrder.mockResolvedValue(authOrder);
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

function request(path: string, body: unknown, method = "POST") {
  return fetch(`${api}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

it.each([{ tenantId: "tenant_other" }, { walletId: "wallet_other" }, { customerId: "cus_other" }, { purpose: "other" }])(
  "rejects a Stripe setup with mismatched server metadata (%j)", async metadata => {
    mocks.getStripeSetup.mockResolvedValue({ ...stripe, metadata: { ...stripe.metadata, ...metadata } });
    const response = await request("/payment-method/confirm", { provider: "stripe", setupIntentId: stripe.id });
    expect(response.status).toBe(403);
    expect(mocks.updateWallet).not.toHaveBeenCalled();
  },
);

it.each([{ tenantId: "tenant_other" }, { walletId: "wallet_other" }, { customerId: "cust_other" }, { purpose: "other" }])(
  "rejects a Razorpay payment with mismatched server order notes (%j)", async notes => {
    mocks.getRazorpayOrder.mockResolvedValue({ ...authOrder, notes: { ...authOrder.notes, ...notes } });
    const response = await request("/payment-method/confirm", {
      provider: "razorpay", paymentId: razorpay.id, billingEmail: "billing@example.test", billingContact: "+910000000000",
    });
    expect(response.status).toBe(403);
    expect(mocks.updateWallet).not.toHaveBeenCalled();
  },
);

it.each([
  { provider: "stripe", customer: stripe.customer, token: stripe.payment_method, confirm: { setupIntentId: stripe.id } },
  { provider: "razorpay", customer: razorpay.customer_id, token: razorpay.token_id, confirm: { paymentId: razorpay.id, billingEmail: "billing@example.test", billingContact: "+910000000000" } },
])("binds a verified $provider method to its own wallet without returning its token", async fixture => {
  const method = { autoRechargePaymentProvider: fixture.provider, autoRechargeCustomerId: fixture.customer, autoRechargePaymentMethodToken: fixture.token };
  const response = await request("/payment-method/confirm", { provider: fixture.provider, ...fixture.confirm });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ data: { provider: fixture.provider, paymentMethodVerified: true } });
  expect(mocks.updateWallet).toHaveBeenCalledWith(expect.objectContaining({
    ...method, tenantId: wallet.tenantId, autoRechargeEnabled: false,
    autoRechargePaymentMethodBinding: walletPaymentMethodBinding({ ...wallet, ...method }),
  }));

  mocks.getWallet.mockResolvedValue({ ...wallet, ...mocks.updateWallet.mock.calls[0][0] });
  const listed = await fetch(api).then(out => out.json());
  expect(listed.data.primaryWallet).toMatchObject({ autoRechargePaymentMethodVerified: true, autoRechargePaymentMethodToken: null });
  expect(listed.data.primaryWallet).not.toHaveProperty("autoRechargePaymentMethodBinding");
});

it("stamps ownership into new Stripe and Razorpay setup records without reusing an unverified customer", async () => {
  mocks.getWallet.mockResolvedValue({ ...wallet, autoRechargeCustomerId: "cus_other", autoRechargePaymentMethodToken: "pm_other" });
  mocks.createStripeCustomer.mockResolvedValue({ id: stripe.customer });
  mocks.createStripeSetup.mockResolvedValue(stripe);
  expect((await request("/payment-method/setup", { provider: "stripe" })).status).toBe(200);
  expect(mocks.createStripeSetup).toHaveBeenCalledWith({ customerId: stripe.customer, metadata: stripe.metadata });

  mocks.getWallet.mockResolvedValue({ ...wallet, autoRechargeCustomerId: "cust_other", autoRechargePaymentMethodToken: "token_other" });
  mocks.createRazorpayCustomer.mockResolvedValue({ id: razorpay.customer_id });
  mocks.createRazorpayOrder.mockResolvedValue(authOrder);
  expect((await request("/payment-method/setup", { provider: "razorpay", contact: "+910000000000" })).status).toBe(200);
  expect(mocks.createRazorpayOrder).toHaveBeenCalledWith(expect.objectContaining({ notes: authOrder.notes }));
});

it("blocks forged payment identity fields and legacy auto-recharge, preserving verified settings saves", async () => {
  const method = { autoRechargePaymentProvider: "stripe", autoRechargeCustomerId: "cus_here", autoRechargePaymentMethodToken: "pm_here" };
  expect((await request("/settings", method, "PUT")).status).toBe(400);
  mocks.getWallet.mockResolvedValue({ ...wallet, ...method });
  expect((await request("/settings", { autoRechargeEnabled: true }, "PUT")).status).toBe(400);
  expect(mocks.updateWallet).not.toHaveBeenCalled();

  mocks.getWallet.mockResolvedValue({ ...wallet, ...method, autoRechargePaymentMethodBinding: walletPaymentMethodBinding({ ...wallet, ...method }) });
  expect((await request("/settings", { autoRechargeEnabled: true, autoRechargeAmountCredits: 600 }, "PUT")).status).toBe(200);
  expect(mocks.updateWallet).toHaveBeenCalledWith({ tenantId: wallet.tenantId, autoRechargeEnabled: true, autoRechargeAmountCredits: 600 });
});
