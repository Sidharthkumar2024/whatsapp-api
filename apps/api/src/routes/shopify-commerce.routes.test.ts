import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
const mocks = vi.hoisted(() => ({ readiness: vi.fn(), importPage: vi.fn() }));
vi.mock("../services/shopifyCatalog.service", () => ({ getShopifyCatalogImport: mocks.readiness, importShopifyCatalog: mocks.importPage }));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    if (req.get("x-test-role")) Object.assign(req, { userId: "authenticated-user", tenantId: "jwt-tenant", userRole: req.get("x-test-role"),
      ...(req.get("x-test-trim") ? { customRole: { permissions: ["integration:manage"] } } : {}) });
    next();
  },
  requireTenantScope: (req: Request & { tenantId?: string }, _res: Response, next: NextFunction) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required")),
}));
import router from "./shopify-commerce.routes";
let server: Server;
let url: string;
const integrationId = "clshopifyconnection00000001";
const catalogId = "clcatalog00000000000000001";
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/shopify-commerce", router);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No HTTP test listener");
  url = `http://127.0.0.1:${address.port}/shopify-commerce/${integrationId}/catalog-import`;
});
afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
beforeEach(() => vi.resetAllMocks());
const headers = { "Content-Type": "application/json", "x-test-role": "BUSINESS_ADMIN" };
const post = (body: object, extra = {}) => fetch(url, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
describe("Shopify catalog import route", () => {
  it("requires authentication and both commerce/integration permissions", async () => {
    expect((await fetch(url)).status).toBe(401);
    expect((await post({ catalogId }, { "x-test-role": "AGENT" })).status).toBe(403);
    expect((await post({ catalogId }, { "x-test-trim": "1" })).status).toBe(403);
    expect(mocks.readiness).not.toHaveBeenCalled(); expect(mocks.importPage).not.toHaveBeenCalled();
  });
  it("binds readiness to the signed-in tenant without caching credentials", async () => {
    mocks.readiness.mockResolvedValue({ canImport: true, catalogs: [{ id: catalogId, name: "Own" }] });
    const response = await fetch(`${url}?tenantId=foreign`, { headers });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.readiness).toHaveBeenCalledExactlyOnceWith({ tenantId: "jwt-tenant", userId: "authenticated-user" }, integrationId);
  });
  it("accepts one explicit batch and preserves the opaque continuation", async () => {
    mocks.importPage.mockResolvedValue({ imported: 2, updated: 0, skipped: 0, conflicts: 0, hasMore: false, nextCursor: null });
    expect((await post({ catalogId, after: "opaque-bound-cursor" })).status).toBe(200);
    expect(mocks.importPage).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "jwt-tenant", userId: "authenticated-user" }), integrationId, { catalogId, after: "opaque-bound-cursor" });
  });
  it("rejects foreign-tenant fields, automatic publishing flags and invalid input before any import", async () => {
    for (const patch of [{ tenantId: "foreign" }, { publishToMeta: true }, { catalogId: "invalid" }, { after: "x".repeat(4097) }]) expect((await post({ catalogId, ...patch })).status).toBe(400);
    expect(mocks.importPage).not.toHaveBeenCalled();
  });
});
