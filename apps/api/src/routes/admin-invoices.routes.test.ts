import express, { type NextFunction, type Request, type Response } from "express";
import { type Server } from "node:http";
import { UserRole, ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import payments from "./admin-payments.routes";

const mocks = vi.hoisted(() => ({ list: vi.fn(), lookup: vi.fn(), pdf: vi.fn(), template: vi.fn(), update: vi.fn(), preview: vi.fn(), audit: vi.fn(), tax: vi.fn(), setTax: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { invoice: { findUnique: mocks.lookup } }, prismaRead: { invoice: { findMany: mocks.list } },
}));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: mocks.audit }));
vi.mock("../services/invoice.service", () => ({
  getInvoiceTemplate: mocks.template, updateInvoiceTemplate: mocks.update, renderInvoiceTemplatePreview: mocks.preview, loadInvoicePdfBytes: mocks.pdf,
}));
vi.mock("../services/customerPlanCheckoutTax.service", async importOriginal => ({
  ...await importOriginal<typeof import("../services/customerPlanCheckoutTax.service")>(),
  getCustomerPlanCheckoutTax: mocks.tax, setCustomerPlanCheckoutTax: mocks.setTax,
}));

let api: string;
let server: Server;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { userId: "test-finance", userRole: req.get("x-role") ?? UserRole.SUPER_ADMIN, platformRole: req.get("x-platform-role"), actorUserId: req.get("x-support") });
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
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

it("restricts checkout tax to finance authority and requires explicit valid values", async () => {
  mocks.tax.mockResolvedValue({ taxBps: 1800, source: "saved" }); mocks.setTax.mockResolvedValue({ taxBps: 0, source: "saved" });
  const patch = (role: string, body: unknown, extra = {}) => fetch(`${api}/settings/checkout-tax`, { method: "PATCH", headers: { "Content-Type": "application/json", "x-platform-role": role, ...extra }, body: JSON.stringify(body) });
  const read = await fetch(`${api}/settings/checkout-tax`, { headers: { "x-platform-role": "AUDITOR" } });
  expect(read.status).toBe(200); expect(await read.json()).toEqual({ success: true, data: { taxBps: 1800, source: "saved", canManage: false } });
  for (const role of ["OPERATIONS", "SUPPORT", "AUDITOR"]) expect((await patch(role, { taxBps: 0 })).status).toBe(403);
  expect((await patch("FINANCE", { taxBps: 0 }, { "x-support": "operator" })).status).toBe(403);
  for (const body of [{ taxBps: -1 }, { taxBps: 10001 }, { taxBps: "1800" }, { taxBps: 1800, tenantId: "foreign" }]) expect((await patch("FINANCE", body)).status).toBe(400);
  expect(mocks.setTax).not.toHaveBeenCalled();
  const response = await patch("FINANCE", { taxBps: 0 }); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
  expect(mocks.setTax).toHaveBeenCalledExactlyOnceWith({ taxBps: 0 }, { userId: "test-finance" });
});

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
