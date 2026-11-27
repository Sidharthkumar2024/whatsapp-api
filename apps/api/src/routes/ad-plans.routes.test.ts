import express, { type ErrorRequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ user: vi.fn(), find: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), list: vi.fn(), audit: vi.fn(), transaction: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: m.user }, adPlan: { findFirst: m.find, findMany: m.list, create: m.create, updateMany: m.update, deleteMany: m.remove }, $transaction: m.transaction } }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/features.service", () => ({ requireFeature: (name: string) => (req: { get(name: string): string }, res: { sendStatus(status: number): void }, next: () => void) => name === "adsIntegration" && req.get("x-disabled") ? res.sendStatus(403) : next() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: { userId?: string }, res: { sendStatus(status: number): void }, next: () => void) => req.userId ? next() : res.sendStatus(401),
  requireTenantScope: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
import router from "./ad-plans.routes";
const id = `c${"d".repeat(24)}`;
const row = { id, tenantId: "jwt-tenant", platform: "META", name: "", objective: "WHATSAPP_MESSAGES", businessName: "", audience: "", destinationUrl: null,
  currency: "INR", dailyBudgetMinor: null, durationDays: 7, countries: [], creative: { headline: "", primaryText: "", description: "", callToAction: "LEARN_MORE", imageUrl: null }, keywords: [], status: "DRAFT", revision: 1,
  createdByUserId: "BUSINESS_ADMIN", createdAt: new Date(), updatedAt: new Date() };
let server: Server;
let url: string;
beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.get("x-role")) Object.assign(req, { userId: req.get("x-role"), userRole: req.get("x-role"), tenantId: "jwt-tenant", ...(req.get("x-support") ? { actorUserId: "support" } : {}) }); next(); });
  app.use("/ad-plans", router);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No test listener");
  url = `http://127.0.0.1:${address.port}/ad-plans`;
});
afterAll(() => new Promise<void>(resolve => { server.close(() => resolve()); }));
beforeEach(async () => {
  Object.values(m).forEach(mock => mock.mockReset());
  m.user.mockImplementation(async ({ where }) => ({ role: where.id, customRole: null }));
  m.find.mockResolvedValue(row); m.list.mockResolvedValue([row]); m.create.mockImplementation(async ({ data }) => ({ ...row, ...data }));
  m.update.mockResolvedValue({ count: 0 }); m.remove.mockResolvedValue({ count: 1 });
  const { prisma } = await import("@nexaflow/db"); m.transaction.mockImplementation(work => work(prisma));
});
const headers = { "Content-Type": "application/json", "x-role": "BUSINESS_ADMIN" };
const post = (body: unknown, extra = {}) => fetch(url, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });

describe("advertising plan API boundaries", () => {
  it("requires authentication, the ads feature and current platform permissions", async () => {
    expect((await fetch(url)).status).toBe(401);
    expect((await post({ platform: "META" }, { "x-disabled": "1" })).status).toBe(403);
    expect((await post({ platform: "META" }, { "x-role": "TEAM_LEAD" })).status).toBe(403);
    expect((await fetch(`${url}/${id}`, { headers: { "x-role": "AGENT" } })).status).toBe(403);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("uses authenticated tenant ownership and returns saved draft readiness without publishing", async () => {
    const response = await post({ platform: "META" });
    expect(response.status).toBe(201); expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).data).toMatchObject({ status: "DRAFT", publication: { available: false }, plannedSpendMinor: null });
    expect(m.create.mock.calls[0][0].data).toMatchObject({ tenantId: "jwt-tenant", createdByUserId: "BUSINESS_ADMIN" });
    expect((await post({ platform: "META", tenantId: "foreign" })).status).toBe(400);
  });

  it("denies support writes and missing/stale revisions", async () => {
    expect((await post({ platform: "META" }, { "x-support": "1" })).status).toBe(403);
    expect((await fetch(`${url}/${id}`, { method: "PATCH", headers, body: JSON.stringify({ name: "Missing revision" }) })).status).toBe(400);
    expect((await fetch(`${url}/${id}`, { method: "PATCH", headers, body: JSON.stringify({ expectedRevision: 9, name: "Stale" }) })).status).toBe(409);
    expect((await fetch(`${url}/${id}`, { method: "DELETE", headers })).status).toBe(400);
    expect(m.create).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
  });

  it("allows a viewer to read and requires the current revision for an owner deletion", async () => {
    expect((await fetch(`${url}?platform=META`, { headers: { "x-role": "TEAM_LEAD" } })).status).toBe(200);
    expect(m.list).toHaveBeenCalledWith({ where: { tenantId: "jwt-tenant", platform: "META" }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }] });
    expect((await fetch(`${url}/${id}?expectedRevision=1`, { method: "DELETE", headers })).status).toBe(200);
    expect(m.remove).toHaveBeenCalledWith({ where: { id, tenantId: "jwt-tenant", revision: 1 } });
  });
});
