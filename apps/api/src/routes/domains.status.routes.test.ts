import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), suspension: vi.fn(), remove: vi.fn(),
  pass: (_req: unknown, _res: unknown, next: () => void) => next() }));
vi.mock("@nexaflow/db", async (original) => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  domain: { findUnique: m.find, delete: m.remove }, auditLog: { findFirst: m.suspension },
  $transaction: (work: (tx: unknown) => unknown) => work({ domain: { update: m.update, updateMany: vi.fn() } }),
} }));
vi.mock("../middleware/auth", () => ({ requireAuth: (req: Request, _res: Response, next: NextFunction) => {
  Object.assign(req, { tenantId: "partner-1", userId: "user-1", userRole: req.get("x-role") }); next();
} }));
vi.mock("../middleware/rbac", async (original) => ({ ...await original<typeof import("../middleware/rbac")>(),
  requirePartnerCapability: () => m.pass, requirePermission: () => m.pass, requirePlatformRequestPolicy: m.pass }));
vi.mock("../middleware/partnerFirstTerm", () => ({ requirePartnerFirstTermPaid: m.pass }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
import router from "./domains.routes";

const domain = (values: Record<string, unknown> = {}) => ({
  id: "domain-1", tenantId: "partner-1", partnerTenantId: null, domain: "panel.example.test", portalType: "CUSTOMER", isPrimary: false,
  status: "PENDING_DNS", dnsStatus: "PENDING", sslStatus: "PENDING", verificationToken: "token", cnameHost: "panel.example.test",
  cnameValue: "edge.example.test", txtHost: "_verify.panel.example.test", txtValue: "token", tenant: { parentTenantId: null }, ...values,
});
let server: Server;
let url = "";
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use(router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => res.status(error.statusCode ?? 500).json({ message: error.message }));
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture did not start.");
  url = `http://127.0.0.1:${address.port}/domain-1`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => { vi.clearAllMocks(); m.update.mockImplementation(async ({ data }) => domain(data)); m.suspension.mockResolvedValue(null); });
const patch = async (role: UserRole, status: string) => (await fetch(url, {
  method: "PATCH", headers: { "content-type": "application/json", "x-role": role }, body: JSON.stringify({ status }),
})).status;

it("never serves an unverified domain, even for the platform team", async () => {
  m.find.mockResolvedValue(domain({ dnsStatus: "TXT_VERIFIED" }));
  expect(await patch(UserRole.SUPER_ADMIN, "LIVE")).toBe(409);
  expect(m.update).not.toHaveBeenCalled();
  m.find.mockResolvedValue(domain({ dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE" }));
  expect(await patch(UserRole.SUPER_ADMIN, "LIVE")).toBe(200);
});

it("keeps a platform suspension until the platform lifts it", async () => {
  m.find.mockResolvedValue(domain({ status: "SUSPENDED" }));
  m.suspension.mockResolvedValueOnce({ user: { role: "SUPER_ADMIN" } });
  expect(await patch(UserRole.WHITE_LABEL_ADMIN, "PENDING_DNS")).toBe(403);
  m.suspension.mockResolvedValueOnce({ user: { role: "WHITE_LABEL_ADMIN" } });
  expect(await patch(UserRole.WHITE_LABEL_ADMIN, "PENDING_DNS")).toBe(200);
});

it("does not let a suspended domain be removed and added again", async () => {
  m.find.mockResolvedValue(domain({ status: "SUSPENDED" }));
  const remove = async () => (await fetch(url, { method: "DELETE", headers: { "x-role": UserRole.WHITE_LABEL_ADMIN } })).status;
  m.suspension.mockResolvedValueOnce({ user: { role: "SUPER_ADMIN" } });
  expect(await remove()).toBe(403);
  expect(m.remove).not.toHaveBeenCalled();
  // Later edits repeat the status, so only the change itself counts.
  expect(m.suspension).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ NOT: { oldValues: { contains: '"status":"SUSPENDED"' } } }) }));
  m.suspension.mockResolvedValueOnce({ user: { role: "WHITE_LABEL_ADMIN" } });
  expect(await remove()).toBe(200);
});
