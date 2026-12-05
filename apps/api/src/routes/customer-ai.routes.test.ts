import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ capability: vi.fn(), copy: vi.fn(), optimizer: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: ((req: RequestWithAuth, _res, next) => {
    if (!req.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
    Object.assign(req, { userId: "owner-a", tenantId: req.header("test-no-tenant") ? undefined : "tenant-a", userRole: req.header("test-role") ?? "BUSINESS_ADMIN", actorUserId: req.header("test-actor"), impersonating: req.header("test-impersonation") === "yes", customRole: req.header("test-no-permission") ? { permissions: [] } : null }); next();
  }) satisfies RequestHandler,
  requireTenantScope: ((req: RequestWithAuth, _res, next) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.MULTI_TENANT_VIOLATION, 400, "Tenant required"))) satisfies RequestHandler,
}));
vi.mock("../services/features.service", () => ({ requireFeature: (flag: string) => ((req, _res, next) => next(req.header("test-disabled") === flag ? new ApiError(ErrorCodes.FORBIDDEN, 403, "Feature unavailable") : undefined)) satisfies RequestHandler }));
vi.mock("../middleware/redisRateLimit", () => ({ redisRateLimit: () => ((_req, _res, next) => next()) satisfies RequestHandler }));
vi.mock("../services/customerTextAi.service", async original => ({ ...await original<typeof import("../services/customerTextAi.service")>(), customerTextAiCapability: m.capability }));
vi.mock("../services/ai.service", async original => ({ ...await original<typeof import("../services/ai.service")>(), generateCopy: m.copy }));
vi.mock("../services/metaAds.service", async original => ({ ...await original<typeof import("../services/metaAds.service")>(), runMetaCampaignOptimizer: m.optimizer }));
import aiRouter from "./ai.routes";
import metaRouter from "./meta-ads.routes";
let server: Server, origin: string;
const signed = { Authorization: "Bearer fixture", "Content-Type": "application/json" };
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api/v1/ai", aiRouter); app.use("/api/v1/meta-ads", metaRouter);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false, error: { message: error instanceof ApiError ? error.message : "Invalid request" } }); app.use(errors);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve)); origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.clearAllMocks(); m.capability.mockResolvedValue({ available: false, reason: "Connect your own provider" }); m.copy.mockResolvedValue([{ id: "variant", text: "Draft" }]); m.optimizer.mockResolvedValue({ findings: [], summary: "No changes" }); });
const endpoints = [{ path: "/api/v1/ai/copy", module: "COPYWRITING", body: { prompt: "An honest product offer", channel: "facebook_ad" } }, { path: "/api/v1/meta-ads/optimizer", module: "ADS_OPTIMIZER", body: { datePreset: "last_7d" } }];
describe.each(endpoints)("customer AI endpoint $path", ({ path, module, body }) => {
  it("returns only non-secret own-scope capability with no-store and no generation", async () => {
    const response = await fetch(`${origin}${path}/capabilities?tenantId=foreign`, { headers: signed });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ success: true, data: { available: false, reason: "Connect your own provider" } });
    expect(m.capability).toHaveBeenCalledExactlyOnceWith("tenant-a", module); expect(m.copy).not.toHaveBeenCalled(); expect(m.optimizer).not.toHaveBeenCalled();
  });
  it.each([
    [{}, 401], [{ ...signed, "test-no-tenant": "yes" }, 400], [{ ...signed, "test-role": "AGENT" }, 403],
    [{ ...signed, "test-role": "SUPER_ADMIN" }, 403], [{ ...signed, "test-role": "WHITE_LABEL_ADMIN" }, 403],
    [{ ...signed, "test-actor": "support" }, 403], [{ ...signed, "test-impersonation": "yes" }, 403],
    [{ ...signed, "test-role": "TEAM_LEAD", "test-no-permission": "yes" }, 403], [{ ...signed, "test-disabled": "aiStudio" }, 403],
  ] as Array<[Record<string, string>, number]>)("denies capability and generation before service work (%j)", async (headers, status) => {
    expect((await fetch(`${origin}${path}/capabilities`, { headers })).status).toBe(status);
    expect((await fetch(`${origin}${path}`, { method: "POST", headers, body: JSON.stringify(body) })).status).toBe(status);
    expect(m.capability).not.toHaveBeenCalled(); expect(m.copy).not.toHaveBeenCalled(); expect(m.optimizer).not.toHaveBeenCalled();
  });
  it("continues using the current actor/tenant and original response shape", async () => {
    const response = await fetch(`${origin}${path}`, { method: "POST", headers: signed, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    if (module === "COPYWRITING") { expect(await response.json()).toMatchObject({ data: { variants: [{ text: "Draft" }] } }); expect(m.copy).toHaveBeenCalledWith("tenant-a", body, "owner-a"); }
    else expect(m.optimizer).toHaveBeenCalledExactlyOnceWith({ tenantId: "tenant-a", userId: "owner-a", datePreset: "last_7d" });
  });
});
it("also gates optimizer capability and generation on Ads integration", async () => {
  for (const method of ["GET", "POST"]) expect((await fetch(`${origin}/api/v1/meta-ads/optimizer${method === "GET" ? "/capabilities" : ""}`, { method, headers: { ...signed, "test-disabled": "adsIntegration" }, ...(method === "POST" ? { body: "{}" } : {}) })).status).toBe(403);
  expect(m.capability).not.toHaveBeenCalled(); expect(m.optimizer).not.toHaveBeenCalled();
});
