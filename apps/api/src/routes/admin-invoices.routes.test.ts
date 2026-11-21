import express, { type NextFunction, type Request, type Response } from "express";
import { type Server } from "node:http";
import { UserRole, ApiError } from "@nexaflow/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import payments from "./admin-payments.routes";

const mocks = vi.hoisted(() => ({ list: vi.fn(), lookup: vi.fn(), pdf: vi.fn(), template: vi.fn(), update: vi.fn(), preview: vi.fn(), audit: vi.fn(),
  swiftRead: vi.fn(), swiftUpdate: vi.fn(), taxRead: vi.fn(), taxUpsert: vi.fn(), transaction: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { invoice: { findUnique: mocks.lookup }, platformSetting: { findUnique: mocks.taxRead }, $transaction: mocks.transaction },
  prismaRead: { invoice: { findMany: mocks.list } },
}));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: mocks.audit }));
vi.mock("../services/invoice.service", () => ({
  getInvoiceTemplate: mocks.template, updateInvoiceTemplate: mocks.update, renderInvoiceTemplatePreview: mocks.preview, loadInvoicePdfBytes: mocks.pdf,
}));
vi.mock("../services/platformSwiftUpiSettings.service", () => ({
  getPlatformSwiftUpiSettings: mocks.swiftRead, updatePlatformSwiftUpiSettings: mocks.swiftUpdate,
}));

let api: string;
let server: Server;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { userId: "test-finance", userRole: req.get("x-role") ?? UserRole.SUPER_ADMIN, platformRole: req.get("x-platform-role"),
      actorUserId: req.get("x-support-actor") });
    next();
  });
  app.use("/api/v1/admin/payments", payments);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ failure: true });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Invoice API fixture did not start.");
  api = `http://127.0.0.1:${address.port}/api/v1/admin/payments`;
});

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.unstubAllEnvs());
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

it("lists invoice rows for finance and audit with deterministic pagination and JSON-safe amounts", async () => {
  mocks.list.mockResolvedValue([{ id: "invoice2", currencySnapshot: { displayCurrency: "INR", exchangeRateMicros: 1_000_000n } }]);
  const response = await fetch(`${api}/invoices?limit=50&cursor=invoice1&tenantId=t1&status=paid`, { headers: { "x-platform-role": "AUDITOR" } });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ data: [{ id: "invoice2", currencySnapshot: { exchangeRateMicros: "1000000" } }] });
  expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({
    where: { tenantId: "t1", status: "paid" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], cursor: { id: "invoice1" }, skip: 1, take: 50,
  }));
});

it("downloads an authenticated PDF and keeps other roles away from invoice data", async () => {
  expect((await fetch(`${api}/invoices/invoice2/pdf`, { headers: { "x-platform-role": "SUPPORT" } })).status).toBe(403);
  expect((await fetch(`${api}/invoices`, { headers: { "x-role": UserRole.BUSINESS_ADMIN } })).status).toBe(403);
  expect(mocks.lookup).not.toHaveBeenCalled();
  expect(mocks.list).not.toHaveBeenCalled();

  mocks.lookup.mockResolvedValue({ id: "invoice2", invoiceNumber: "INV-2611-0002" });
  mocks.pdf.mockResolvedValue(Buffer.from("%PDF-fixture"));
  const response = await fetch(`${api}/invoices/invoice2/pdf`, { headers: { "x-platform-role": "FINANCE" } });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("application/pdf");
  expect(response.headers.get("content-disposition")).toContain("INV-2611-0002.pdf");
  expect(await response.text()).toBe("%PDF-fixture");
});

it("allows finance to edit the future invoice template and auditors to preview it", async () => {
  const patch = (role: string, body: unknown) => fetch(`${api}/invoice-template`, {
    method: "PATCH", headers: { "Content-Type": "application/json", "x-platform-role": role }, body: JSON.stringify(body),
  });
  const template = { issuerName: "Sample issuer", footerText: "Thank you (example)." };
  expect((await patch("AUDITOR", template)).status).toBe(403);
  expect((await patch("FINANCE", { ...template, footerText: "\u0000tampered" })).status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
  mocks.update.mockResolvedValue(template);
  const updated = await patch("FINANCE", template);
  expect(updated.status).toBe(200);
  expect(await updated.json()).toEqual({ success: true, data: template });
  expect(mocks.update).toHaveBeenCalledWith(template, { userId: "test-finance", tenantId: null });
  mocks.preview.mockResolvedValue(Buffer.from("%PDF-preview"));
  expect(await fetch(`${api}/invoice-template/pdf`, { headers: { "x-platform-role": "AUDITOR" } }).then(response => response.text())).toBe("%PDF-preview");
});

it("allows platform finance to configure SwiftUPI and rejects partner and support-session access", async () => {
  const url = `${api}/settings/swiftupi`;
  const view = { enabled: false, mode: "test", configured: false, apiKeyLast4: null, hasWebhookSecret: false, webhookPath: "/api/v1/webhooks/swiftupi" };
  mocks.swiftRead.mockResolvedValue(view);
  const auditor = await fetch(url, { headers: { "x-platform-role": "AUDITOR" } });
  expect(auditor.status).toBe(200);
  expect(auditor.headers.get("cache-control")).toBe("no-store");
  expect(await auditor.json()).toEqual({ success: true, data: { ...view, canManage: false } });
  expect((await fetch(url, { headers: { "x-role": UserRole.WHITE_LABEL_ADMIN } })).status).toBe(403);
  expect((await fetch(url, { headers: { "x-support-actor": "user" } })).status).toBe(403);

  const body = { enabled: false, mode: "test", apiKey: "sk_test_fixture", webhookSecret: "fixture-webhook-key" };
  const patch = (role: string) => fetch(url, {
    method: "PATCH", headers: { "Content-Type": "application/json", "x-platform-role": role }, body: JSON.stringify(body),
  });
  expect((await patch("AUDITOR")).status).toBe(403);
  expect(mocks.swiftUpdate).not.toHaveBeenCalled();
  const configured = { ...view, configured: true, hasWebhookSecret: true, apiKeyLast4: "ture" };
  mocks.swiftUpdate.mockResolvedValue(configured);
  const saved = await patch("FINANCE");
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ success: true, data: { ...configured, canManage: true } });
  expect(mocks.swiftUpdate).toHaveBeenCalledExactlyOnceWith(body, { userId: "test-finance" });
});

it("retains the deployment tax fallback and lets finance save an audited zero-rate override", async () => {
  const url = `${api}/settings/checkout-tax`;
  vi.stubEnv("CUSTOMER_PLAN_CHECKOUT_TAX_BPS", "1800");
  mocks.taxRead.mockResolvedValue({ customerPlanCheckoutTaxBps: null });
  const auditor = await fetch(url, { headers: { "x-platform-role": "AUDITOR" } });
  expect(auditor.headers.get("cache-control")).toBe("no-store");
  expect(await auditor.json()).toEqual({ success: true, data: { taxBps: 1800, source: "deployment", canManage: false } });
  expect((await fetch(url, { headers: { "x-role": UserRole.WHITE_LABEL_ADMIN } })).status).toBe(403);
  expect((await fetch(url, { headers: { "x-support-actor": "user" } })).status).toBe(403);

  const patch = (role: string, taxBps: unknown) => fetch(url, {
    method: "PATCH", headers: { "Content-Type": "application/json", "x-platform-role": role }, body: JSON.stringify({ taxBps }),
  });
  expect((await patch("AUDITOR", 0)).status).toBe(403);
  for (const invalid of [null, "1800", -1, 1800.5, 10001]) expect((await patch("FINANCE", invalid)).status).toBe(400);
  expect(mocks.transaction).not.toHaveBeenCalled();

  const tx = { platformSetting: { upsert: mocks.taxUpsert } };
  mocks.transaction.mockImplementation(callback => callback(tx));
  mocks.taxUpsert.mockImplementation(async () => {
    mocks.taxRead.mockResolvedValue({ customerPlanCheckoutTaxBps: 0 });
    return { id: "platform" };
  });
  const saved = await patch("FINANCE", 0);
  expect(await saved.json()).toEqual({ success: true, data: { taxBps: 0, source: "saved", canManage: true } });
  expect(mocks.taxUpsert).toHaveBeenCalledWith(expect.objectContaining({ update: { customerPlanCheckoutTaxBps: 0 } }));
  expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, resource: "CustomerPlanCheckoutTax", newValues: { taxBps: 0 } }), tx);
  expect(await fetch(url).then(response => response.json())).toMatchObject({ data: { taxBps: 0, source: "saved" } });
});

it("keeps the checkout tax unconfigured when there is no valid approved rate", async () => {
  vi.stubEnv("CUSTOMER_PLAN_CHECKOUT_TAX_BPS", "invalid");
  mocks.taxRead.mockResolvedValue(null);
  expect(await fetch(`${api}/settings/checkout-tax`).then(response => response.json())).toMatchObject({ data: { taxBps: null, source: "unset" } });
});
