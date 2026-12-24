// Schema tests for the customer self-recharge route. Mirrors the
// zod schema inline so the test stays fast — no Express graph or
// Prisma client imported.

import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, UserRole, WalletType } from "@nexaflow/shared";
import customerWallets from "./customer-wallets.routes";

const mocks = vi.hoisted(() => ({
  findWallet: vi.fn(), ensureWallet: vi.fn(), stripeRecharge: vi.fn(), razorpayRecharge: vi.fn(), bankRecharge: vi.fn(), setting: vi.fn(), adjust: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { wallet: { findUnique: mocks.findWallet }, tenant: { findUnique: async () => ({ aiCreditsPerMonth: 300, status: "ACTIVE" }) }, platformSetting: { findUnique: mocks.setting }, creditRule: { findMany: async () => [] } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/wallet.service", () => ({ ensureWallet: mocks.ensureWallet, updateWalletSettings: vi.fn(), adjustWalletIdempotent: mocks.adjust }));
vi.mock("../services/paymentOrder.service", () => ({ initiateStripeRecharge: mocks.stripeRecharge, initiateRazorpayRecharge: mocks.razorpayRecharge }));
vi.mock("../services/rechargeRequest.service", () => ({ createRechargeRequest: mocks.bankRecharge, listRechargeRequests: vi.fn() }));

const rechargeSchema = z.object({
  amount: z.number().int().positive(),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(3)
    .regex(/^[A-Z]{3}$/i, "Currency must be a 3-letter ISO code")
    .optional(),
  idempotencyKey: z.string().min(8).max(80),
  gateway: z.enum(["RAZORPAY", "STRIPE"]).default("RAZORPAY"),
  walletType: z.nativeEnum(WalletType).default(WalletType.WHATSAPP_USAGE),
});

describe("rechargeSchema", () => {
  const baseValidBody = {
    amount: 50_000,
    idempotencyKey: "recharge_test_001",
  };

  it("accepts the minimal valid body", () => {
    const parsed = rechargeSchema.parse(baseValidBody);
    expect(parsed.gateway).toBe("RAZORPAY"); // default
    expect(parsed.walletType).toBe(WalletType.WHATSAPP_USAGE); // default
    expect(parsed.amount).toBe(50_000);
  });

  it("accepts Stripe and explicit AI credit wallet recharge", () => {
    const parsed = rechargeSchema.parse({
      ...baseValidBody,
      gateway: "STRIPE",
      walletType: WalletType.AI_CREDIT,
      currency: "USD",
    });
    expect(parsed.gateway).toBe("STRIPE");
    expect(parsed.walletType).toBe(WalletType.AI_CREDIT);
    expect(parsed.currency).toBe("USD");
  });

  it("rejects non-integer amount (fractional paise are invalid)", () => {
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, amount: 100.5 }),
    ).toThrow();
  });

  it("rejects zero / negative amount", () => {
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, amount: 0 }),
    ).toThrow();
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, amount: -100 }),
    ).toThrow();
  });

  it("rejects short idempotency keys (<8)", () => {
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, idempotencyKey: "short1" }),
    ).toThrow();
  });

  it("rejects long idempotency keys (>80)", () => {
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, idempotencyKey: "x".repeat(81) }),
    ).toThrow();
  });

  it("accepts a 3-letter ISO currency code", () => {
    const parsed = rechargeSchema.parse({ ...baseValidBody, currency: "INR" });
    expect(parsed.currency).toBe("INR");
  });

  it("rejects malformed currency", () => {
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, currency: "INDIA" }),
    ).toThrow();
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, currency: "US" }),
    ).toThrow();
  });

  it("rejects unknown gateway", () => {
    expect(() =>
      rechargeSchema.parse({ ...baseValidBody, gateway: "PAYPAL" }),
    ).toThrow();
  });

  it("strips arbitrary unknown fields (defense against spoofing tenantId)", () => {
    const parsed = rechargeSchema.parse({
      ...baseValidBody,
      tenantId: "evil",
      walletId: "evil",
      status: "SUCCEEDED",
    });
    expect("tenantId" in parsed).toBe(false);
    expect("walletId" in parsed).toBe(false);
    expect("status" in parsed).toBe(false);
  });
});

describe("Customer AI wallet", () => {
  let server: Server;
  let base: string;
  const primaryWallet = { id: "whatsapp-wallet", type: WalletType.WHATSAPP_USAGE };
  const existingAiWallet = { id: "ai-wallet", type: WalletType.AI_CREDIT, balanceCredits: 42 };
  const savedMethodStatus = {
    autoRechargePaymentMethodToken: null,
    autoRechargePaymentMethodVerified: false,
    autoRechargePaymentMethodNeedsVerification: false,
  };

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Object.assign(req, { userId: "customer", tenantId: "tenant-a", userRole: UserRole.BUSINESS_ADMIN });
      next();
    });
    app.use("/wallets", customerWallets);
    app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
      res.status(error.statusCode ?? 500).json({ message: error.message });
    });
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Wallet test server failed to start.");
    base = `http://127.0.0.1:${address.port}/wallets`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.ensureWallet.mockResolvedValue(primaryWallet);
    mocks.findWallet.mockResolvedValue(null);
  });

  it("keeps existing balances readable without provisioning a new customer AI wallet", async () => {
    const primary = { ...primaryWallet, ...savedMethodStatus };
    const ai = { ...existingAiWallet, ...savedMethodStatus };
    const off = { aiCreditsEnabled: false, messageBillingEnabled: false, monthlyAiCredits: 0, aiPrices: [] };
    const first = await fetch(base);
    expect(first.status).toBe(200);
    expect((await first.json()).data).toEqual({ wallets: [primary], primaryWallet: primary, aiWallet: null, ...off });
    expect(mocks.ensureWallet).toHaveBeenCalledTimes(1);
    expect(mocks.ensureWallet).toHaveBeenCalledWith("tenant-a", WalletType.WHATSAPP_USAGE);
    expect(mocks.findWallet).toHaveBeenCalledWith({ where: { tenantId_type: { tenantId: "tenant-a", type: WalletType.AI_CREDIT } } });

    mocks.findWallet.mockResolvedValue({ ...existingAiWallet, autoRechargePaymentMethodToken: "legacy-token", autoRechargePaymentMethodBinding: "stale-binding" });
    const legacy = await fetch(base);
    const legacyAiWallet = { ...ai, autoRechargePaymentMethodNeedsVerification: true };
    expect((await legacy.json()).data).toEqual({ wallets: [primary, legacyAiWallet], primaryWallet: primary, aiWallet: legacyAiWallet, ...off });
  });

  it.each([
    ["/recharge", { gateway: "RAZORPAY", idempotencyKey: "wallet-fixture-razorpay" }],
    ["/recharge", { gateway: "STRIPE", idempotencyKey: "wallet-fixture-stripe" }],
    ["/recharge-requests", { reference: "wallet-fixture-transfer" }],
  ])("rejects an AI top-up at %s while AI credits are off", async (path, options) => {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 5000, walletType: WalletType.AI_CREDIT, ...options }),
    });
    expect(response.status).toBe(403);
    expect(mocks.stripeRecharge).not.toHaveBeenCalled();
    expect(mocks.razorpayRecharge).not.toHaveBeenCalled();
    expect(mocks.bankRecharge).not.toHaveBeenCalled();
  });

  it("refuses money for the WhatsApp wallet, which pays for nothing while Meta bills directly", async () => {
    const response = await fetch(`${base}/recharge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: 5000, idempotencyKey: "wallet-fixture-usage" }) });
    expect(response.status).toBe(403);
    expect((await response.json()).message).toContain("Meta bills your WhatsApp messages directly");
    expect(mocks.razorpayRecharge).not.toHaveBeenCalled();
  });

  it("shows AI credits first, adds the monthly credits and accepts a top-up once they are on", async () => {
    const { setAiCreditsEnabled } = await import("../services/aiCredits.service");
    const { prisma } = await import("@nexaflow/db");
    Object.assign(prisma.platformSetting, { upsert: vi.fn() });
    await setAiCreditsEnabled(true);
    try {
      mocks.ensureWallet.mockImplementation(async (_tenant: string, type: WalletType) => type === WalletType.AI_CREDIT ? existingAiWallet : primaryWallet);
      const data = (await (await fetch(base)).json()).data;
      expect(data).toMatchObject({ aiCreditsEnabled: true, monthlyAiCredits: 300, primaryWallet: { id: "ai-wallet" } });
      expect(data.aiPrices).toHaveLength(4);
      expect(mocks.adjust).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", amountCredits: 300, referenceType: "PlanAiCredits" }));
      mocks.bankRecharge.mockResolvedValue({ id: "request" });
      await fetch(`${base}/recharge-requests`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: 5000, walletType: WalletType.AI_CREDIT, reference: "bank-ref" }) });
      expect(mocks.bankRecharge).toHaveBeenCalledWith(expect.objectContaining({ walletType: WalletType.AI_CREDIT }));
    } finally { await setAiCreditsEnabled(false); }
  });
});
