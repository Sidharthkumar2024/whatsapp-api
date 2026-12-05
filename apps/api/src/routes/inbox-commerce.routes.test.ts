import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
const m = vi.hoisted(() => ({ list: vi.fn(), send: vi.fn(), status: vi.fn(), offers: vi.fn(), preview: vi.fn(), create: vi.fn(), check: vi.fn(), share: vi.fn() }));
vi.mock("../services/inboxCommerce.service", () => ({ listInboxCommerce: m.list, sendInboxCommerce: m.send, getInboxCommerceSend: m.status }));
vi.mock("../services/inboxShopifyOffers.service", () => ({ listInboxShopifyOffers: m.offers, previewInboxShopifyOffer: m.preview, createInboxShopifyOffer: m.create, checkInboxShopifyOffer: m.check, shareInboxShopifyOffer: m.share }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../lib/realtime", () => ({ emitToConversation: vi.fn() }));
vi.mock("../middleware/auth", () => ({ requireAuth: (req: Request, _res: Response, next: NextFunction) => {
  if (req.get("x-test-role")) Object.assign(req, { tenantId: "jwt-tenant", userId: "jwt-user", userRole: req.get("x-test-role"),
    ...(req.get("x-test-trim") ? { customRole: { permissions: ["conversation:read"] } } : {}) }); next();
}, requireTenantScope: (req: Request & { tenantId?: string }, _res: Response, next: NextFunction) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in")) }));
import router from "./inbox-commerce.routes";
let server: Server; let base: string;
const catalogId = "clcatalog00000000000000001"; const integrationId = "clshopifyconnection00000001";
const requestId = "131e5f0b-003e-4583-9361-3981646bd8e7";
const headers = { "Content-Type": "application/json", "x-test-role": "AGENT" };
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/conversations", router);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No test listener");
  base = `http://127.0.0.1:${address.port}/conversations/chat-a/commerce`;
});
afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
beforeEach(() => { vi.clearAllMocks(); m.list.mockResolvedValue({ catalogs: [], products: [] }); m.send.mockResolvedValue({ messageId: "message-a", outcome: "CONFIRMED" }); });
const post = (path: string, body: unknown, extra = {}) => fetch(`${base}${path}`, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
it("requires sign-in and both current read/reply permissions", async () => {
  expect((await fetch(base)).status).toBe(401);
  expect((await fetch(base, { headers: { ...headers, "x-test-trim": "1" } })).status).toBe(403);
  expect(m.list).not.toHaveBeenCalled();
});
it("allows assigned Agent browsing via a server-derived actor/tenant scope and no-store response", async () => {
  const result = await fetch(base, { headers }); expect(result.status).toBe(200); expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(m.list).toHaveBeenCalledWith({ tenantId: "jwt-tenant", actorUserId: "jwt-user", conversationId: "chat-a" }, {});
});
it("rejects caller tenant fields, foreign retailer substitutions and invalid command references before the service", async () => {
  const input = { requestId, catalogId, productId: "80001", kind: "PRODUCT", body: "Product details" };
  expect((await post("/send", { ...input, tenantId: "foreign" })).status).toBe(400);
  expect((await post("/send", { ...input, retailerId: "foreign-SKU" })).status).toBe(400);
  expect((await post("/send", { ...input, requestId: "invalid" })).status).toBe(400);
  expect(m.send).not.toHaveBeenCalled();
});
it("preserves a command UUID and marks an unknown provider outcome as accepted for review", async () => {
  m.send.mockResolvedValue({ messageId: "message-a", outcome: "UNCONFIRMED", error: "Check conversation" });
  const input = { requestId, catalogId, productId: "80001", kind: "PRODUCT", body: " Product details " };
  const result = await post("/send", input); expect(result.status).toBe(202);
  expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "jwt-tenant" }), { ...input, body: "Product details" });
});
it("requires explicit discount confirmation and rejects arbitrary caller currency", async () => {
  const input = { requestId, integrationId, code: "SAVE10", discountType: "FIXED_AMOUNT", discountValue: 1000, usageLimit: 1, endsAt: new Date(Date.now() + 86400000).toISOString(), confirmationToken: "opaque-server-preview-token" };
  expect((await post("/offers", input)).status).toBe(400);
  expect((await post("/offers", { ...input, confirmed: true, currency: "USD" })).status).toBe(400);
  expect(m.create).not.toHaveBeenCalled();
});
