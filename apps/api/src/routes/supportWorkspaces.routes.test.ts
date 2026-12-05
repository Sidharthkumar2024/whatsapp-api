import express, { type Request, type Response, type NextFunction } from "express";
import type { Server } from "node:http";
import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ workspaces: vi.fn() }));
vi.mock("../middleware/auth", () => ({ requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => { Object.assign(req, { userRole: req.get("x-role") ?? "SUPER_ADMIN", userId: "platform-owner" }); next(); } }));
vi.mock("../services/supportTicket.service", () => ({ listPlatformTicketWorkspaces: m.workspaces, getPlatformTicket: vi.fn(), listPlatformTickets: vi.fn(), platformReplyToTicket: vi.fn(), updatePlatformTicket: vi.fn() }));
import router from "./admin-support-tickets.routes";
let server: Server; let endpoint: string;
beforeAll(async () => {
  const app = express(); app.use("/support", router); app.use((error: { statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ZodError ? 400 : error.statusCode ?? 500).json({ success: false }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); }); const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture server unavailable."); endpoint = `http://127.0.0.1:${address.port}/support/workspaces`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.workspaces.mockResolvedValue({ items: [], hasMore: false }); });
it("permits the platform support reader and validates the bounded search", async () => {
  expect((await fetch(endpoint + "?search=Studio")).status).toBe(200); expect(m.workspaces).toHaveBeenCalledWith("Studio");
  m.workspaces.mockClear(); expect((await fetch(endpoint + "?search=" + "x".repeat(121))).status).toBe(400); expect(m.workspaces).not.toHaveBeenCalled();
});
it.each(["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN", "AGENT"])("does not expose global workspace names to %s", async role => {
  expect((await fetch(endpoint, { headers: { "x-role": role } })).status).toBe(403); expect(m.workspaces).not.toHaveBeenCalled();
});
