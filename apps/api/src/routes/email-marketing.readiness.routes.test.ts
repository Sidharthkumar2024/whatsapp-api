import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes, type UserRole } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ readiness: vi.fn(), campaign: vi.fn() }));
vi.mock("../services/email.service", () => ({ getMarketingEmailReadiness: m.readiness }));
vi.mock("../services/emailCampaign.service", () => ({ activateEmailCampaign: m.campaign, cancelEmailCampaign: m.campaign, createEmailCampaign: m.campaign, getEmailCampaign: m.campaign, listEmailCampaigns: m.campaign }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const role = req.get("x-fixture-role");
    if (!role) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
    Object.assign(req, { tenantId: req.get("x-fixture-tenant"), userId: "operator", userRole: role as UserRole, ...(req.get("x-fixture-restricted") ? { customRole: { permissions: [] } } : {}) }); next();
  },
  requireTenantScope: (req: RequestWithAuth, _res: Response, next: NextFunction) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.FORBIDDEN, 403, "Workspace required.")),
}));
import router from "./email-marketing.routes";
let server: Server; let origin: string;
const headers = { "x-fixture-role": "BUSINESS_ADMIN", "x-fixture-tenant": "owned-workspace" };
const readiness = { configured: false, transport: null, senderPolicy: "PLATFORM", reason: "TRANSPORT_NOT_CONFIGURED", checkedAt: "2026-12-05T12:00:00.000Z", deliveryVerified: false };
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api/v1/email-marketing", router);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ApiError ? error.statusCode : 500).json({ success: false }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); }); const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture server missing."); origin = `http://127.0.0.1:${address.port}/api/v1/email-marketing/readiness`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.readiness.mockResolvedValue(readiness); });
it("requires the existing authenticated workspace and TEAM_MANAGE boundary", async () => {
  expect((await fetch(origin)).status).toBe(401);
  expect((await fetch(origin, { headers: { "x-fixture-role": "BUSINESS_ADMIN" } })).status).toBe(403);
  expect((await fetch(origin, { headers: { ...headers, "x-fixture-role": "TEAM_LEAD" } })).status).toBe(403);
  expect((await fetch(origin, { headers: { ...headers, "x-fixture-restricted": "yes" } })).status).toBe(403);
  expect(m.readiness).not.toHaveBeenCalled(); expect(m.campaign).not.toHaveBeenCalled();
});
it("reads only the verified request tenant and returns noncacheable safe metadata without campaign effects", async () => {
  const response = await fetch(`${origin}?tenantId=foreign-workspace`, { headers }); expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store"); expect(await response.json()).toEqual({ success: true, data: readiness });
  expect(m.readiness).toHaveBeenCalledWith("owned-workspace"); expect(m.campaign).not.toHaveBeenCalled();
});
