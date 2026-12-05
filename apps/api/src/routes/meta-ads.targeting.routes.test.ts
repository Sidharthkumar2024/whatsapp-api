import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const mocks = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
    Object.assign(req, { tenantId: req.header("test-no-tenant") ? undefined : "workspace-a", userId: "owner", userRole: req.header("test-role") ?? "BUSINESS_ADMIN" }); next();
  }) satisfies RequestHandler,
  requireTenantScope: ((req: RequestWithAuth, _res, next) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant context required"))) satisfies RequestHandler,
}));
vi.mock("../services/metaAds.service", async original => ({ ...await original<typeof import("../services/metaAds.service")>(), searchMetaTargeting: mocks.search }));
import router from "./meta-ads.routes";
let server: Server, origin: string;
const signed = { Authorization: "Bearer fixture" };
beforeAll(async () => {
  const app = express(); app.use("/api/v1/meta-ads", router);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false, error: { message: error instanceof ApiError ? error.message : "Invalid request" } }); app.use(errors);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/meta-ads/targeting-search`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.clearAllMocks(); mocks.search.mockResolvedValue({ choices: [{ id: "meta-1", name: "Sports", kind: "INTEREST" }], accountId: "123", truncated: false }); });

describe("Meta targeting search endpoint", () => {
  it("searches using authenticated workspace and read permission with no-store results", async () => {
    const response = await fetch(`${origin}?kind=INTEREST&q=%20Sports%20`, { headers: signed });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toMatchObject({ success: true, data: { accountId: "123", truncated: false, choices: [{ id: "meta-1", name: "Sports" }] } });
    expect(mocks.search).toHaveBeenCalledExactlyOnceWith({ tenantId: "workspace-a", kind: "INTEREST", q: "Sports" });
  });
  it.each([
    [{}, 401], [{ ...signed, "test-role": "AGENT" }, 403], [{ ...signed, "test-no-tenant": "yes" }, 400],
  ] as Array<[Record<string, string>, number]>)("enforces login, read permission and tenant scope (%s)", async (headers, status) => {
    expect((await fetch(`${origin}?kind=LOCATION&q=Delhi`, { headers })).status).toBe(status); expect(mocks.search).not.toHaveBeenCalled();
  });
  it.each(["kind=INVALID&q=Delhi", "kind=LOCATION&q=x", "kind=LOCATION&q=Delhi&tenantId=foreign", "kind=LOCATION&q=Delhi&accessToken=client-token", "kind=LOCATION&q=Delhi&accountId=foreign", "kind=LOCATION&kind=INTEREST&q=Delhi", `kind=INTEREST&q=${"x".repeat(101)}`])("rejects invalid inputs or client scope/credential overrides (%s)", async query => {
    expect((await fetch(`${origin}?${query}`, { headers: signed })).status).toBe(400); expect(mocks.search).not.toHaveBeenCalled();
  });
  it("preserves provider unavailability rather than converting it to an empty result", async () => {
    mocks.search.mockRejectedValue(new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta targeting search is unavailable for this connection."));
    const response = await fetch(`${origin}?kind=DEMOGRAPHIC&q=Parents`, { headers: signed });
    expect(response.status).toBe(502); expect(await response.json()).toMatchObject({ success: false, error: { message: "Meta targeting search is unavailable for this connection." } });
  });
});
