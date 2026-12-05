import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const mocks = vi.hoisted(() => ({ daily: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
    Object.assign(req, { tenantId: req.header("test-no-tenant") ? undefined : "workspace-a", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", ...(req.header("test-denied") ? { customRole: { permissions: [] } } : {}) }); next();
  }) satisfies RequestHandler,
  requireTenantScope: ((req: RequestWithAuth, _res, next) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required"))) satisfies RequestHandler,
}));
vi.mock("../services/metaAds.service", async original => ({ ...await original<typeof import("../services/metaAds.service")>(), getAccountDailyInsights: mocks.daily }));
import router from "./meta-ads.routes";
let server: Server, origin: string;
const signed = { Authorization: "Bearer fixture" };
beforeAll(async () => {
  const app = express(); app.use("/api/v1/meta-ads", router);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false, error: { message: error instanceof ApiError ? error.message : "Invalid request" } }); app.use(errors);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/meta-ads/analytics/daily`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.clearAllMocks(); mocks.daily.mockImplementation(async ({ datePreset }: { datePreset: string }) => ({ accountId: "123", datePreset, rows: [], truncated: false })); });

describe("daily Meta account analytics route", () => {
  it.each(["today", "yesterday", "last_7d", "last_28d", "this_month"])("uses the verified tenant and allowed %s date preset", async datePreset => {
    const response = await fetch(`${origin}?datePreset=${datePreset}`, { headers: signed }); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("private, no-store");
    expect(await response.json()).toEqual({ success: true, data: { accountId: "123", datePreset, rows: [], truncated: false } });
    expect(mocks.daily).toHaveBeenCalledExactlyOnceWith({ tenantId: "workspace-a", datePreset });
  });
  it("defaults to the same last-seven-day range as the dashboard", async () => {
    expect((await fetch(origin, { headers: signed })).status).toBe(200); expect(mocks.daily).toHaveBeenCalledExactlyOnceWith({ tenantId: "workspace-a", datePreset: "last_7d" });
  });
  it.each([[{}, 401], [{ ...signed, "test-role": "AGENT" }, 403], [{ ...signed, "test-no-tenant": "yes" }, 400], [{ ...signed, "test-denied": "yes" }, 403]] as Array<[Record<string, string>, number]>)("requires authentication, read permission and tenant (%s)", async (headers, status) => {
    expect((await fetch(origin, { headers })).status).toBe(status); expect(mocks.daily).not.toHaveBeenCalled();
  });
  it.each(["datePreset=maximum", "datePreset=today&datePreset=yesterday", "datePreset=today&accountId=foreign", "datePreset=today&tenantId=foreign", "datePreset=today&accessToken=client-secret", "datePreset=today&after=arbitrary", "datePreset=today&limit=9999"])("rejects invalid ranges and client scope/paging overrides (%s)", async query => {
    expect((await fetch(`${origin}?${query}`, { headers: signed })).status).toBe(400); expect(mocks.daily).not.toHaveBeenCalled();
  });
  it("preserves service failure instead of returning an empty report", async () => {
    mocks.daily.mockRejectedValue(new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta daily insights could not be verified.")); const response = await fetch(origin, { headers: signed });
    expect(response.status).toBe(502); expect(await response.json()).toMatchObject({ success: false, error: { message: "Meta daily insights could not be verified." } });
  });
});
