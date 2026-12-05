import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, type UserRole } from "@nexaflow/shared";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";

const m = vi.hoisted(() => ({
  findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), send: vi.fn(), audit: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { emailCampaignTemplate: m },
}));
vi.mock("../services/emailMarketing.service", () => ({ emailBroadcastToSegment: m.send }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const role = req.get("x-fixture-role");
    if (!role) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
    Object.assign(req, {
      tenantId: req.get("x-fixture-tenant"),
      userId: "operator",
      userRole: role as UserRole,
      ...(req.get("x-fixture-restricted") ? { customRole: { permissions: [] } } : {}),
    });
    next();
  },
  requireTenantScope: (req: RequestWithAuth, _res: Response, next: NextFunction) =>
    next(req.tenantId ? undefined : new ApiError(ErrorCodes.FORBIDDEN, 403, "Workspace required.")),
}));
import router from "./email-marketing.routes";

let server: Server;
let origin: string;
const headers = { "x-fixture-role": "BUSINESS_ADMIN", "x-fixture-tenant": "owned-workspace", "Content-Type": "application/json" };
const content = { name: "Renewal notice", subject: "Time to renew", body: "Use <renew> today.\nThank you!" };
const summary = { id: "owned", name: content.name, subject: content.subject, updatedAt: "2026-11-28T10:00:00.000Z" };
const detail = { ...summary, body: content.body };
const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError("fixture", { code, clientVersion: "test" });

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/email-marketing", router);
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err instanceof ApiError ? err.statusCode : err instanceof ZodError ? 400 : 500).json({ success: false });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Email template route fixture did not start.");
  origin = `http://127.0.0.1:${address.port}/api/v1/email-marketing/templates`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  m.findMany.mockResolvedValue([summary]);
  m.findUnique.mockResolvedValue(detail);
  m.create.mockResolvedValue(detail);
  m.update.mockResolvedValue(detail);
  m.delete.mockResolvedValue({ id: "owned" });
});

it("requires an authenticated tenant and the same permission as email campaigns", async () => {
  expect((await fetch(origin)).status).toBe(401);
  expect((await fetch(origin, { headers: { "x-fixture-role": "BUSINESS_ADMIN" } })).status).toBe(403);
  expect((await fetch(origin, { headers: { ...headers, "x-fixture-role": "TEAM_LEAD" } })).status).toBe(403);
  expect((await fetch(origin, { headers: { ...headers, "x-fixture-restricted": "yes" } })).status).toBe(403);
  expect(m.findMany).not.toHaveBeenCalled();
});

it("lists, opens, creates, updates and deletes only scoped template data with no outbound send", async () => {
  const list = await fetch(`${origin}?tenantId=foreign-workspace`, { headers });
  expect(list.status).toBe(200);
  expect(list.headers.get("cache-control")).toBe("private, no-store");
  expect(await list.json()).toEqual({ success: true, data: [summary] });
  expect(m.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { tenantId: "owned-workspace" },
    select: { id: true, name: true, subject: true, updatedAt: true },
  }));
  const create = await fetch(origin, { method: "POST", headers, body: JSON.stringify({ ...content, name: "  Renewal notice  " }) });
  expect(create.status).toBe(201);
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ data: { ...content, design: Prisma.DbNull, tenantId: "owned-workspace" } }));
  expect(await (await fetch(`${origin}/owned`, { headers })).json()).toEqual({ success: true, data: detail });
  expect(m.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "owned", tenantId: "owned-workspace" } }));
  const edit = await fetch(`${origin}/owned`, { method: "PATCH", headers, body: JSON.stringify({ body: content.body }) });
  expect(edit.status).toBe(200);
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "owned", tenantId: "owned-workspace" }, data: { body: content.body, design: Prisma.DbNull } }));
  const remove = await fetch(`${origin}/owned`, { method: "DELETE", headers });
  expect(await remove.json()).toEqual({ success: true, data: null });
  expect(m.delete).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "owned", tenantId: "owned-workspace" } }));
  expect(m.audit.mock.calls.map(([data]) => [data.tenantId, data.action, data.resourceId])).toEqual([
    ["owned-workspace", "CREATE", "owned"], ["owned-workspace", "UPDATE", "owned"], ["owned-workspace", "DELETE", "owned"],
  ]);
  expect(m.send).not.toHaveBeenCalled();
});

it("rejects foreign templates, tenant overrides, empty changes and conflicting names", async () => {
  m.findUnique.mockResolvedValue(null);
  m.update.mockRejectedValue(prismaError("P2025"));
  m.delete.mockRejectedValue(prismaError("P2025"));
  expect((await fetch(`${origin}/foreign`, { headers })).status).toBe(404);
  expect((await fetch(`${origin}/foreign`, { method: "PATCH", headers, body: JSON.stringify({ subject: "Changed" }) })).status).toBe(404);
  expect((await fetch(`${origin}/foreign`, { method: "DELETE", headers })).status).toBe(404);
  expect((await fetch(`${origin}/owned`, { method: "PATCH", headers, body: "{}" })).status).toBe(400);
  expect((await fetch(origin, { method: "POST", headers, body: JSON.stringify({ ...content, tenantId: "foreign-workspace" }) })).status).toBe(400);
  expect(m.create).not.toHaveBeenCalled();
  m.create.mockRejectedValue(prismaError("P2002"));
  expect((await fetch(origin, { method: "POST", headers, body: JSON.stringify(content) })).status).toBe(409);
  expect(m.audit).not.toHaveBeenCalled();
});
