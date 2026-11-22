import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import router from "./swiftupi-webhook.routes";

const mocks = vi.hoisted(() => ({
  checkout: vi.fn(), addOn: vi.fn(), androidOrder: vi.fn(), walletOrder: vi.fn(), credential: vi.fn(),
  settle: vi.fn(), settleBlueTick: vi.fn(), settleAndroid: vi.fn(), settleWallet: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: {
  customerPlanCheckout: { findFirst: mocks.checkout },
  customerBlueTickOrder: { findUnique: mocks.addOn },
  partnerAndroidOrder: { findUnique: mocks.androidOrder },
  paymentOrder: { findFirst: mocks.walletOrder },
} }));
vi.mock("../services/platformSwiftUpiSettings.service", () => ({ loadPlatformSwiftUpiCredentials: mocks.credential }));
vi.mock("../services/customerPlanCheckout.service", () => ({ handlePaidCustomerPlanSwiftUpiOrder: mocks.settle }));
vi.mock("../services/customerBlueTick.service", () => ({ handlePaidBlueTickSwiftUpiOrder: mocks.settleBlueTick }));
vi.mock("../services/partnerAndroidPurchase.service", () => ({ handlePaidPartnerAndroidOrder: mocks.settleAndroid }));
vi.mock("../services/partnerWalletTopUp.service", () => ({ handlePaidPartnerWalletTopUp: mocks.settleWallet }));

const reference = `c${"a".repeat(24)}`;
const credentialId = "old-credential-version";
const webhookSecret = "fixture-old-webhook-secret";
const providerOrderId = "ORD_fictional1234";
const success = { event: "payment.success", mode: "live", data: { client_order_id: reference, order_id: providerOrderId, amount: "123.45" } };
let server: Server;
let url: string;

function send(payload: unknown, secret = webhookSecret, seconds = Math.floor(Date.now() / 1000)) {
  const raw = JSON.stringify(payload);
  const signature = createHmac("sha256", secret).update(`${seconds}.`).update(raw).digest("hex");
  return fetch(url, { method: "POST", headers: {
    "Content-Type": "application/json", "X-Gateway-Timestamp": String(seconds), "X-Gateway-Signature": signature,
  }, body: raw });
}

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, raw) => { (req as Request & { rawBody?: Buffer }).rawBody = raw; } }));
  app.use("/api/v1/webhooks/swiftupi", router);
  app.use((error: { statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ success: false });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Webhook test listener unavailable.");
  url = `http://127.0.0.1:${address.port}/api/v1/webhooks/swiftupi`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.checkout.mockResolvedValue({ id: reference, gatewayCredentialId: credentialId });
  mocks.addOn.mockResolvedValue(null);
  mocks.androidOrder.mockResolvedValue(null);
  mocks.walletOrder.mockResolvedValue(null);
  mocks.credential.mockResolvedValue({ credentialId, value: { webhookSecret, mode: "live" } });
});

describe("platform SwiftUPI payment callback", () => {
  it("authenticates with the checkout's historical key and sends only the verified references to settlement", async () => {
    expect((await send(success)).status).toBe(200);
    expect(mocks.checkout).toHaveBeenCalledWith({ where: { gateway: "SWIFTUPI", id: reference }, select: { id: true, gatewayCredentialId: true } });
    expect(mocks.credential).toHaveBeenCalledExactlyOnceWith({ credentialId });
    expect(mocks.settle).toHaveBeenCalledExactlyOnceWith(reference, providerOrderId, credentialId);
  });

  it("rejects a stale timestamp and incorrect signing secret or mode", async () => {
    expect((await send(success, webhookSecret, Math.floor(Date.now() / 1000) - 301)).status).toBe(403);
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect((await send(success, "other-key-always-fails")).status).toBe(403);
    expect((await send({ ...success, mode: "test" })).status).toBe(403);
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("routes only a signed Blue Tick payment to the add-on order with its original credential", async () => {
    mocks.checkout.mockResolvedValue(null);
    mocks.addOn.mockResolvedValue({ id: reference, gatewayCredentialId: credentialId });
    expect((await send(success, "another-secret")).status).toBe(403);
    expect(mocks.settleBlueTick).not.toHaveBeenCalled();
    expect((await send(success)).status).toBe(200);
    expect(mocks.credential).toHaveBeenLastCalledWith({ credentialId });
    expect(mocks.settleBlueTick).toHaveBeenCalledExactlyOnceWith(reference, providerOrderId, credentialId);
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("settles the APK order only after authenticating with its original gateway credential", async () => {
    mocks.checkout.mockResolvedValue(null);
    mocks.addOn.mockResolvedValue(null);
    mocks.androidOrder.mockResolvedValue({ id: reference, gatewayCredentialId: credentialId });
    expect((await send(success, "another-secret")).status).toBe(403);
    expect(mocks.settleAndroid).not.toHaveBeenCalled();
    expect((await send(success)).status).toBe(200);
    expect(mocks.credential).toHaveBeenLastCalledWith({ credentialId });
    expect(mocks.settleAndroid).toHaveBeenCalledExactlyOnceWith(reference, providerOrderId, credentialId);
    expect(mocks.settleBlueTick).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("settles only an authenticated partner wallet top-up with the original credential", async () => {
    mocks.checkout.mockResolvedValue(null);
    mocks.walletOrder.mockResolvedValue({ id: reference, swiftUpiCredentialId: credentialId });
    expect((await send(success, "another-secret")).status).toBe(403);
    expect(mocks.settleWallet).not.toHaveBeenCalled();
    expect((await send(success)).status).toBe(200);
    expect(mocks.walletOrder).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: reference, gateway: "SWIFTUPI", walletType: "PARTNER_CREDIT" },
    }));
    expect(mocks.credential).toHaveBeenLastCalledWith({ credentialId });
    expect(mocks.settleWallet).toHaveBeenCalledExactlyOnceWith(reference, providerOrderId, credentialId);
    expect(mocks.settleAndroid).not.toHaveBeenCalled();
  });

  it("acknowledges the provider's test-mode dashboard event using the active live secret", async () => {
    const dashboardTest = {
      event: "webhook.test", mode: "test",
      data: { message: "Webhook is working", at: Math.floor(Date.now() / 1000) },
    };
    const response = await send(dashboardTest);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.credential).toHaveBeenCalledExactlyOnceWith({ forExistingOrder: true });
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.androidOrder).not.toHaveBeenCalled();
    expect(mocks.walletOrder).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("requires a valid signature for a dashboard diagnostic and never looks up its order fields", async () => {
    const dashboardTest = { ...success, event: "webhook.test", mode: "test" };
    expect((await send(dashboardTest, "incorrect-webhook-secret")).status).toBe(403);
    expect((await send(dashboardTest, webhookSecret, Math.floor(Date.now() / 1000) - 301)).status).toBe(403);
    expect((await send(dashboardTest)).status).toBe(200);
    expect(mocks.checkout).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("accepts signed documented test and unrelated events without settling a plan", async () => {
    expect((await send({ event: "test", mode: "live" })).status).toBe(200);
    expect(mocks.credential).toHaveBeenLastCalledWith({ forExistingOrder: true });
    expect((await send({ ...success, event: "payment.refunded" })).status).toBe(200);
    expect(mocks.settle).not.toHaveBeenCalled();
  });

  it("allows retry when authenticated server-side settlement fails", async () => {
    mocks.settle.mockRejectedValueOnce(new Error("provider unavailable"));
    expect((await send(success)).status).toBe(500);
  });
});
