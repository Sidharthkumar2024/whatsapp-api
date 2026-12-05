import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";
const m = vi.hoisted(() => ({ get: vi.fn(), clone: vi.fn(), update: vi.fn(), audit: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    Object.assign(req, { userId: "owner", tenantId: "tenant-a", userRole: req.headers["x-role"] ?? "BUSINESS_ADMIN", ...(req.headers["x-trim"] && { customRole: { permissions: [] } }) }); next();
  }, requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/social.service", () => ({ getPost: m.get, clonePost: m.clone, updatePost: m.update, connectAccount: vi.fn(), createPost: vi.fn(), deleteAccount: vi.fn(), deletePost: vi.fn(), listAccounts: vi.fn(), listPosts: vi.fn(), setAccountStatus: vi.fn() }));
vi.mock("../services/socialPublish.service", () => ({ publishPostNow: vi.fn() }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit }));
import router from "./social.routes";
let server: Server; let endpoint: string;
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/social", router);
  app.use((error: { statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ZodError ? 400 : error.statusCode ?? 500).json({ success: false }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture server unavailable."); endpoint = `http://127.0.0.1:${address.port}/social`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.clone.mockResolvedValue({ id: "new-draft", status: "DRAFT" }); m.get.mockResolvedValue({ id: "post" }); m.update.mockResolvedValue({ status: "DRAFT", scheduledAt: null }); });

it("scopes detail and clone by authenticated tenant and audits the new draft only", async () => {
  expect((await fetch(`${endpoint}/posts/post?tenantId=tenant-b`)).status).toBe(200);
  expect(m.get).toHaveBeenCalledWith("tenant-a", "post");
  expect((await fetch(`${endpoint}/posts/post/clone`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tenantId: "tenant-b" }) })).status).toBe(201);
  expect(m.clone).toHaveBeenCalledWith("tenant-a", "post");
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", userId: "owner", resourceId: "new-draft", newValues: { clonedFrom: "post", status: "DRAFT" } }));
});
it.each([{}, { "x-trim": "true" }])("denies Agent/custom-role access before detail or clone (%j)", async custom => {
  const headers = Object.keys(custom).length ? custom : { "x-role": "AGENT" };
  expect((await fetch(`${endpoint}/posts/post`, { headers })).status).toBe(403);
  expect((await fetch(`${endpoint}/posts/post/clone`, { method: "POST", headers })).status).toBe(403);
  expect(m.get).not.toHaveBeenCalled(); expect(m.clone).not.toHaveBeenCalled();
});
it("validates the loaded revision and passes its exact UTC value to the edit CAS", async () => {
  const patch = (expectedUpdatedAt: string) => fetch(`${endpoint}/posts/post`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ caption: "Edited", expectedUpdatedAt }) });
  expect((await patch("yesterday")).status).toBe(400); expect(m.update).not.toHaveBeenCalled();
  expect((await patch("2026-12-03T00:00:00.000Z")).status).toBe(200);
  expect(m.update).toHaveBeenCalledWith("tenant-a", "post", { caption: "Edited", expectedUpdatedAt: "2026-12-03T00:00:00.000Z" });
});
