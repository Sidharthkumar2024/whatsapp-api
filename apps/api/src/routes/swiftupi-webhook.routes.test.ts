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
vi.mock("../services/partnerWalletTopUp.service", () => ({ handlePaidPartnerWalletTopUp: mocks.settleWallet }));
vi.mock("../services/customerPlanCheckout.service", () => ({ handlePaidCustomerPlanSwiftUpiOrder: mocks.settle }));
vi.mock("../services/customerBlueTick.service", () => ({ handlePaidBlueTickSwiftUpiOrder: mocks.settleBlueTick }));
vi.mock("../services/partnerAndroidPurchase.service", () => ({ handlePaidPartnerAndroidOrder: mocks.settleAndroid }));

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
  mocks.checkout.mockResolvedValue(null);
  mocks.addOn.mockResolvedValue(null);
  mocks.androidOrder.mockResolvedValue(null);
  mocks.walletOrder.mockResolvedValue(null);
  mocks.credential.mockResolvedValue({ credentialId, value: { webhookSecret, mode: "live" } });
});

describe("signed SwiftUPI partner wallet callback", () => {
  it("uses the original encrypted credential and passes only stored wallet references to settlement", async () => {
    mocks.walletOrder.mockResolvedValue({ id: reference, swiftUpiCredentialId: credentialId });
    expect((await send(success)).status).toBe(200);
    expect(mocks.walletOrder).toHaveBeenCalledWith({ where: { id: reference, gateway: "SWIFTUPI", walletType: "PARTNER_CREDIT" }, select: { id: true, swiftUpiCredentialId: true } });
    expect(mocks.credential).toHaveBeenCalledExactlyOnceWith({ credentialId });
    expect(mocks.settleWallet).toHaveBeenCalledExactlyOnceWith(reference, providerOrderId, credentialId);
  });

  it("rejects a stale timestamp, wrong signing key and wrong mode before crediting", async () => {
    mocks.walletOrder.mockResolvedValue({ id: reference, swiftUpiCredentialId: credentialId });
    expect((await send(success, webhookSecret, Math.floor(Date.now() / 1000) - 301)).status).toBe(403);
    expect((await send(success, "wrong-signing-key")).status).toBe(403);
    expect((await send({ ...success, mode: "test" })).status).toBe(403);
    expect(mocks.settleWallet).not.toHaveBeenCalled();
  });

  it("acknowledges the signed dashboard diagnostic without inspecting order references", async () => {
    const response = await send({ ...success, event: "webhook.test", mode: "test" });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.credential).toHaveBeenCalledExactlyOnceWith({ forExistingOrder: true });
    expect(mocks.walletOrder).not.toHaveBeenCalled();
    expect(mocks.settleWallet).not.toHaveBeenCalled();
  });

  it("does not settle a refunded or unknown-order event", async () => {
    expect((await send({ ...success, event: "payment.refunded" })).status).toBe(200);
    expect((await send(success)).status).toBe(200);
    expect(mocks.settleWallet).not.toHaveBeenCalled();
  });

  it("returns a retryable failure when provider-verified settlement is unavailable", async () => {
    mocks.walletOrder.mockResolvedValue({ id: reference, swiftUpiCredentialId: credentialId });
    mocks.settleWallet.mockRejectedValueOnce(new Error("provider unavailable"));
    expect((await send(success)).status).toBe(500);
  });
});

describe("signed SwiftUPI customer and APK dispatch", () => {
  it.each(["checkout", "addOn", "androidOrder"] as const)("binds a %s callback to its stored credential and provider order", async kind => {
    mocks[kind].mockResolvedValue({ id: reference, gatewayCredentialId: credentialId });
    expect((await send(success)).status).toBe(200);
    const handler = kind === "checkout" ? mocks.settle : kind === "addOn" ? mocks.settleBlueTick : mocks.settleAndroid;
    expect(handler).toHaveBeenCalledExactlyOnceWith(reference, providerOrderId, credentialId);
    expect(mocks.credential).toHaveBeenCalledExactlyOnceWith({ credentialId }); expect(mocks.settleWallet).not.toHaveBeenCalled();
  });
  it("does not accept an unbound key version, wrong mode or refund as customer settlement", async () => {
    mocks.checkout.mockResolvedValue({ id: reference, gatewayCredentialId: credentialId });
    mocks.credential.mockResolvedValueOnce(null); expect((await send(success)).status).toBe(403);
    expect((await send({ ...success, mode: "test" })).status).toBe(403);
    expect((await send({ ...success, event: "payment.refunded" })).status).toBe(200);
    expect(mocks.settle).not.toHaveBeenCalled(); expect(mocks.settleBlueTick).not.toHaveBeenCalled(); expect(mocks.settleAndroid).not.toHaveBeenCalled();
  });
});
