import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ capabilities: vi.fn(), list: vi.fn(), connect: vi.fn(), setup: vi.fn(), check: vi.fn(), disconnect: vi.fn(), destinations: vi.fn(), outbounds: vi.fn(), create: vi.fn(), update: vi.fn(), cancel: vi.fn(), webhook: vi.fn() }));
vi.mock("../middleware/auth", () => ({ requireAuth: ((req: RequestWithAuth, _res, next) => {
  if (!req.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
  req.userId = "operator"; req.tenantId = "tenant"; req.authSessionVersion = 7;
  req.userRole = (req.get("x-role") ?? "SUPER_ADMIN") as UserRole; req.platformRole = req.get("x-platform-role") as RequestWithAuth["platformRole"]; next();
}) satisfies RequestHandler, requireTenantScope: ((_req, _res, next) => next()) satisfies RequestHandler }));
vi.mock("../services/telegramAccess.service", () => ({ telegramCapabilities: m.capabilities }));
vi.mock("../services/telegramConnection.service", () => ({ listTelegramConnections: m.list, connectTelegram: m.connect, setupTelegramWebhook: m.setup, checkTelegramConnection: m.check, disconnectTelegram: m.disconnect }));
vi.mock("../services/telegramOutbound.service", () => ({ listTelegramDestinations: m.destinations, listTelegramOutbounds: m.outbounds, createTelegramOutbound: m.create, updateTelegramOutbound: m.update, cancelTelegramOutbound: m.cancel }));
vi.mock("../services/telegramInbound.service", () => ({ acceptTelegramWebhook: m.webhook }));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}) }));
import { telegramRouter } from "./telegram.routes";
let server: Server, base: string;
beforeAll(async () => { const app = express(); app.use(express.json()); app.use("/api/v1/telegram", telegramRouter); const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error instanceof ApiError ? error.statusCode : 400).json({ message: error.message }); app.use(errors); await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); }); const address = server.address(); if (!address || typeof address === "string") throw new Error("No fixture server."); base = `http://127.0.0.1:${address.port}/api/v1/telegram`; });
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.capabilities.mockResolvedValue({ enabled: false }); m.connect.mockResolvedValue({ id: "cktelegramconnection000000001" }); });
const paths = [["POST", "/connections"], ["POST", "/connections/cktelegramconnection000000001/setup"], ["POST", "/connections/cktelegramconnection000000001/check"], ["POST", "/connections/cktelegramconnection000000001/disconnect"], ["POST", "/outbounds"], ["PATCH", "/outbounds/cktelegramoutbound000000001"], ["POST", "/outbounds/cktelegramoutbound000000001/cancel"]];
it.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("%s denied every Telegram mutation before body/service/provider work", async role => {
  for (const [method, path] of paths) { const response = await fetch(base + path, { method, headers: { Authorization: "Bearer fixture", "x-platform-role": role, "Content-Type": "application/json" }, body: JSON.stringify({ deliberatelyInvalid: true }) }); expect(response.status, `${role} ${path}`).toBe(403); }
  for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled();
});
it.each(["OWNER", "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("%s retains safe capability reads and captured HTTP actor version", async role => { const response = await fetch(`${base}/capabilities`, { headers: { Authorization: "Bearer fixture", "x-platform-role": role } }); expect(response.status).toBe(200); expect(m.capabilities).toHaveBeenCalledWith({ tenantId: "tenant", userId: "operator", authSessionVersion: 7, platformSessionId: undefined, impersonating: false }); });
it.each(["OWNER", undefined])("platform %s preserves Owner and legacy-null valid connection intent", async role => { const response = await fetch(`${base}/connections`, { method: "POST", headers: { Authorization: "Bearer fixture", "Content-Type": "application/json", ...(role ? { "x-platform-role": role } : {}) }, body: JSON.stringify({ token: "synthetic-not-a-real-token" }) }); expect(response.status).toBe(201); expect(m.connect).toHaveBeenCalledOnce(); });
it("normal customer permissions are unchanged by the platform-only wrapper", async () => { const response = await fetch(`${base}/connections`, { method: "POST", headers: { Authorization: "Bearer fixture", "Content-Type": "application/json", "x-role": "BUSINESS_ADMIN", "x-platform-role": "AUDITOR" }, body: JSON.stringify({ token: "synthetic-not-a-real-token" }) }); expect(response.status).toBe(201); expect(m.connect).toHaveBeenCalledOnce(); });
