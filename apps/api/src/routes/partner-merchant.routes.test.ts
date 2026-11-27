import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, Permissions } from "@nexaflow/shared";
import { ZodError } from "zod";

const m = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn(), disable: vi.fn(), updateTax: vi.fn(), credentials: vi.fn(), catalog: vi.fn(), checkoutEnabled: vi.fn(), countPrices: vi.fn(), begin: vi.fn(), check: vi.fn(), reconcile: vi.fn(), credentialRow: vi.fn(), checkoutRow: vi.fn(), providerCheck: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { secretVaultEntry: { findFirst: m.credentialRow }, partnerRetailCheckout: { findFirst: m.checkoutRow }, partnerRetailPrice: { count: m.countPrices } } }));
vi.mock("../services/partnerMerchantGateway.service", async original => ({
  ...await original<typeof import("../services/partnerMerchantGateway.service")>(),
  listMerchantGateways: m.list, saveMerchantGateway: m.save, disableMerchantGateway: m.disable,
  loadMerchantCredentials: m.credentials, updatePartnerMerchantTax: m.updateTax,
}));
vi.mock("../services/partnerRetailCheckout.service", () => ({ getPartnerRetailCheckoutCatalog: m.catalog, partnerRetailCheckoutEnabled: m.checkoutEnabled, beginPartnerRetailCheckout: m.begin, checkPartnerRetailCheckout: m.check, reconcilePartnerMerchantWebhook: m.reconcile }));
vi.mock("../services/partnerMerchantClient", async original => ({ ...await original<typeof import("../services/partnerMerchantClient")>(), checkMerchantIntent: m.providerCheck }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => next(req.get("x-role") ? undefined : new ApiError("UNAUTHORIZED", 401, "Sign in required")),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
import { merchantPaymentWebhookRouter, partnerMerchantRouter, partnerRetailCheckoutRouter } from "./partner-merchant.routes";

const credentialId = "cm0merchant000000000000001";
const checkoutId = "cm0checkout000000000000001";
const planId = "cm0plan0000000000000000001";
const gateway = { gateway: "RAZORPAY", enabled: true, mode: "live", apiSecret: "fixture-private-api-secret", keyId: "rzp_live_fixture", webhookSecret: "fixture-private-webhook-secret", issuerName: "Fixture issuer", taxBps: 0, autoChargeWholesale: false };
let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify(req, _res, raw) { Object.assign(req, { rawBody: raw }); } }));
  app.use((req, _res, next) => {
    Object.assign(req, { userRole: req.get("x-role"), userId: "actor-a", tenantId: "tenant-a", partnerRole: req.get("x-partner-role") ?? null,
      impersonating: req.get("x-support-session") === "yes", ...(req.get("x-permissions") ? { customRole: { permissions: req.get("x-permissions")!.split(",") } } : {}) });
    next();
  });
  app.use("/gateways", partnerMerchantRouter); app.use("/retail", partnerRetailCheckoutRouter); app.use("/hooks", merchantPaymentWebhookRouter);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ success: false }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No test server");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  m.list.mockResolvedValue([{ id: credentialId, gateway: "RAZORPAY", keyHint: "rzp_live_fixture", enabled: false }]);
  m.save.mockResolvedValue({ id: credentialId, gateway: "RAZORPAY", enabled: false });
  m.disable.mockResolvedValue({ enabled: false });
  m.updateTax.mockResolvedValue({ id: credentialId, taxBps: 0 });
  m.credentials.mockResolvedValue({ value: gateway, active: true });
  m.catalog.mockResolvedValue({ enabled: false, plans: [], gateways: [], checkouts: [] });
  m.begin.mockResolvedValue({ id: checkoutId, status: "CREATED" });
  m.check.mockResolvedValue({ id: checkoutId, status: "REVIEW" });
  m.credentialRow.mockResolvedValue({ tenantId: "partner-a" });
  m.checkoutRow.mockResolvedValue({ id: checkoutId, tenantId: "customer-a" });
  m.providerCheck.mockResolvedValue({ id: "plink_example", reference: checkoutId, amountInPaisa: 120000, currency: "INR", paid: true, failed: false, live: true, paymentUrl: null });
});
const request = (path: string, role?: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, {
  method, headers: { ...(role ? { "x-role": role } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
});

describe("merchant configuration ownership", () => {
  it("requires authentication and accepts only the partner owner, including the legacy owner", async () => {
    expect((await request("/gateways")).status).toBe(401);
    for (const role of ["AGENT", "BUSINESS_ADMIN", "SUPER_ADMIN"]) expect((await request("/gateways", role)).status).toBe(403);
    for (const partnerRole of ["ADMIN", "STAFF"]) expect((await request("/gateways", "WHITE_LABEL_ADMIN", "GET", undefined, { "x-partner-role": partnerRole })).status).toBe(403);
    expect((await request("/gateways", "WHITE_LABEL_ADMIN")).status).toBe(200);
    expect((await request("/gateways", "WHITE_LABEL_ADMIN", "GET", undefined, { "x-partner-role": "OWNER" })).status).toBe(200);
    expect(m.list).toHaveBeenCalledTimes(2);
    expect(m.list).toHaveBeenLastCalledWith("tenant-a");
  });
  it("blocks support sessions and derives the saving tenant/actor from auth", async () => {
    expect((await request("/gateways", "WHITE_LABEL_ADMIN", "PUT", gateway, { "x-support-session": "yes" })).status).toBe(403);
    expect(m.save).not.toHaveBeenCalled();
    const response = await request("/gateways", "WHITE_LABEL_ADMIN", "PUT", gateway);
    expect(response.status).toBe(200);
    expect(m.save).toHaveBeenCalledWith("tenant-a", "actor-a", gateway);
    const text = await response.text();
    expect(text).not.toContain(gateway.apiSecret); expect(text).not.toContain(gateway.webhookSecret);
  });
  it("shows checkout readiness only to the active white-label owner", async () => {
    m.checkoutEnabled.mockReturnValue(false);
    m.countPrices.mockResolvedValue(2);
    expect((await request("/gateways/setup", "WHITE_LABEL_ADMIN", "GET", undefined, { "x-partner-role": "ADMIN" })).status).toBe(403);
    expect((await request("/gateways/setup", "WHITE_LABEL_ADMIN", "GET", undefined, { "x-support-session": "yes" })).status).toBe(403);
    expect(m.countPrices).not.toHaveBeenCalled();

    const response = await request("/gateways/setup", "WHITE_LABEL_ADMIN");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { onlineCheckoutEnabled: false, publishedAnnualPrices: 2, gateways: [{ id: credentialId }] },
    });
    expect(m.countPrices).toHaveBeenCalledExactlyOnceWith({
      where: {
        partnerTenantId: "tenant-a",
        isActive: true,
        currency: "INR",
        priceInPaisa: { gt: 0 },
        plan: { billingCycle: { in: ["annual", "yearly"], mode: "insensitive" } },
      },
    });
  });
  it("lets only the authenticated partner owner update a gateway's tax rate", async () => {
    const path = `/gateways/${credentialId}/tax`;
    const body = { taxBps: 0 };
    expect((await request(path, "WHITE_LABEL_ADMIN", "PATCH", body, { "x-partner-role": "ADMIN" })).status).toBe(403);
    expect((await request(path, "WHITE_LABEL_ADMIN", "PATCH", body, { "x-support-session": "yes" })).status).toBe(403);
    for (const invalid of [{ taxBps: -1 }, { taxBps: 10001 }, { taxBps: 18.5 }, { ...body, tenantId: "another-partner" }]) {
      expect((await request(path, "WHITE_LABEL_ADMIN", "PATCH", invalid)).status).toBe(400);
    }
    expect(m.updateTax).not.toHaveBeenCalled();
    const response = await request(path, "WHITE_LABEL_ADMIN", "PATCH", body);
    expect(response.status).toBe(200);
    expect(m.updateTax).toHaveBeenCalledExactlyOnceWith("tenant-a", "actor-a", credentialId, 0);
    expect(await response.json()).toEqual({ success: true, data: { id: credentialId, taxBps: 0 } });
  });
  it("requires the owner account to revoke new payments and passes only the authenticated tenant", async () => {
    const path = `/gateways/${credentialId}/disable`;
    expect((await request(path, "WHITE_LABEL_ADMIN", "POST", {}, { "x-partner-role": "ADMIN" })).status).toBe(403);
    expect((await request(path, "WHITE_LABEL_ADMIN", "POST", {}, { "x-support-session": "yes" })).status).toBe(403);
    expect(m.disable).not.toHaveBeenCalled();
    expect((await request(path, "WHITE_LABEL_ADMIN", "POST", {})).status).toBe(200);
    expect(m.disable).toHaveBeenCalledWith("tenant-a", "actor-a", credentialId);
  });
});

describe("retail customer checkout boundary", () => {
  const body = { planId, credentialId, expectedAmountInPaisa: 120000, idempotencyKey: "2ae1d370-c559-4b10-91f1-c74efed280d7" };
  it("requires the business billing role and rejects support-session checkout/check", async () => {
    for (const role of ["AGENT", "WHITE_LABEL_ADMIN", "SUPER_ADMIN"]) expect((await request("/retail", role)).status).toBe(403);
    expect((await request("/retail", "BUSINESS_ADMIN", "GET", undefined, { "x-permissions": Permissions.CONVERSATION_READ })).status).toBe(403);
    for (const [path, method] of [["/retail", "GET"], ["/retail", "POST"], [`/retail/${checkoutId}/check-status`, "POST"]]) {
      expect((await request(path, "BUSINESS_ADMIN", method, method === "POST" ? body : undefined, { "x-support-session": "yes" })).status).toBe(403);
    }
    expect(m.begin).not.toHaveBeenCalled(); expect(m.check).not.toHaveBeenCalled();
  });
  it("uses the authenticated customer and rejects client tenant/amount overrides", async () => {
    expect((await request("/retail", "BUSINESS_ADMIN", "POST", { ...body, tenantId: "another-customer" })).status).toBe(400);
    expect((await request("/retail", "BUSINESS_ADMIN", "POST", { ...body, expectedAmountInPaisa: -1 })).status).toBe(400);
    expect((await request("/retail", "BUSINESS_ADMIN", "POST", body)).status).toBe(200);
    expect(m.begin).toHaveBeenCalledWith({ ...body, tenantId: "tenant-a", userId: "actor-a" });
    expect((await request(`/retail/${checkoutId}/check-status`, "BUSINESS_ADMIN", "POST", {})).status).toBe(200);
    expect(m.check).toHaveBeenCalledWith("tenant-a", checkoutId);
  });
});

describe("signed merchant webhook", () => {
  const payload = { event: "payment_link.paid", payload: { payment_link: { entity: { id: "plink_example", status: "paid", amount: 1 } } }, tenantId: "forged-customer" };
  const hmac = (raw: string) => createHmac("sha256", gateway.webhookSecret).update(raw).digest("hex");
  it("rejects an unsigned or modified callback before looking up a payment", async () => {
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", payload)).status).toBe(403);
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", payload, { "x-razorpay-signature": hmac("different raw body") })).status).toBe(403);
    expect(m.reconcile).not.toHaveBeenCalled(); expect(m.check).not.toHaveBeenCalled();
  });
  it("uses the stored credential and stored checkout tenant, not callback amount/status/customer", async () => {
    const response = await request(`/hooks/${credentialId}`, undefined, "POST", payload, { "x-razorpay-signature": hmac(JSON.stringify(payload)) });
    expect(response.status).toBe(200);
    expect(m.credentials).toHaveBeenCalledWith("partner-a", credentialId);
    expect(m.reconcile).toHaveBeenCalledWith("partner-a", credentialId, "plink_example");
    expect(m.check).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain(gateway.webhookSecret);
  });
  it("acknowledges an unrelated signed event without activating a checkout", async () => {
    const unrelated = { event: "payment.captured", payload: { payment: { entity: { id: "pay_unrelated" } } } };
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", unrelated, { "x-razorpay-signature": hmac(JSON.stringify(unrelated)) })).status).toBe(200);
    expect(m.reconcile).not.toHaveBeenCalled();
  });
  it("returns a retryable response when authoritative reconciliation fails", async () => {
    m.reconcile.mockRejectedValueOnce(new ApiError("BAD_REQUEST", 502, "Provider unavailable"));
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", payload, { "x-razorpay-signature": hmac(JSON.stringify(payload)) })).status).toBe(502);
  });
  it("verifies Stripe signature timestamps and supports multiple signatures", async () => {
    m.credentials.mockResolvedValue({ value: { ...gateway, gateway: "STRIPE" }, active: true });
    const payload = { type: "checkout.session.completed", data: { object: { id: "cs_live_example" } } };
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", gateway.webhookSecret).update(`${timestamp}.${JSON.stringify(payload)}`).digest("hex");
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", payload, { "Stripe-Signature": `t=${timestamp},v1=${"0".repeat(64)},v1=${signature}` })).status).toBe(200);
    const stale = String(Number(timestamp) - 301);
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", payload, { "Stripe-Signature": `t=${stale},v1=${signature}` })).status).toBe(403);
  });
  it("verifies SwiftUPI's timestamped raw body before extracting its order reference", async () => {
    m.credentials.mockResolvedValue({ value: { ...gateway, gateway: "SWIFTUPI" }, active: true });
    const payload = { event: "payment.success", data: { order_id: "ORD-FIXTURE", amount: "0.01", status: "paid" } };
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", gateway.webhookSecret).update(`${timestamp}.${JSON.stringify(payload)}`).digest("hex");
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", payload, { "X-Gateway-Timestamp": timestamp, "X-Gateway-Signature": signature })).status).toBe(200);
    expect(m.reconcile).toHaveBeenCalledWith("partner-a", credentialId, "ORD-FIXTURE");
    m.reconcile.mockClear();
    expect((await request(`/hooks/${credentialId}`, undefined, "POST", { ...payload, data: { ...payload.data, amount: "999.00" } }, { "X-Gateway-Timestamp": timestamp, "X-Gateway-Signature": signature })).status).toBe(403);
    expect(m.reconcile).not.toHaveBeenCalled();
  });
});
