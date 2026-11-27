import express, { type ErrorRequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ readiness: vi.fn(), setup: vi.fn(), audit: vi.fn() }));
vi.mock("../services/shopifyWebhookSetup.service", () => ({ getShopifyWebhookReadiness: m.readiness, setupShopifyWebhooks: m.setup }));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: { userId?: string }, res: { sendStatus: (status: number) => void }, next: () => void) => req.userId ? next() : res.sendStatus(401),
  requireTenantScope: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
import router from "./integrations.routes";

let server: Server;
let base: string;
const id = `c${"w".repeat(24)}`;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.get("x-role")) Object.assign(req, { userRole: req.get("x-role"), userId: "admin", tenantId: "authenticated-tenant", ...(req.get("x-support") ? { actorUserId: "support" } : {}) });
    next();
  });
  app.use("/integrations", router);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test listener did not bind");
  base = `http://127.0.0.1:${address.port}/integrations/${id}/shopify/webhooks`;
});
afterAll(() => new Promise<void>(resolve => { server.close(() => resolve()); }));
beforeEach(() => { vi.clearAllMocks(); m.readiness.mockResolvedValue({ integrationId: id, state: "ACTION_REQUIRED", topics: [] }); m.setup.mockResolvedValue({ integrationId: id, state: "PARTIAL", topics: [{ topic: "orders/create", status: "CREATED" }] }); });
const headers = { "Content-Type": "application/json", "x-role": "BUSINESS_ADMIN" };

describe("Shopify webhook setup routes", () => {
  it("requires an authenticated workspace admin for readiness and setup", async () => {
    expect((await fetch(base)).status).toBe(401);
    for (const role of ["AGENT", "TEAM_LEAD", "WHITE_LABEL_ADMIN", "SUPER_ADMIN"]) {
      expect((await fetch(base, { headers: { "x-role": role } })).status).toBe(403);
      expect((await fetch(`${base}/setup`, { method: "POST", headers: { ...headers, "x-role": role }, body: "{}" })).status).toBe(403);
    }
    expect(m.readiness).not.toHaveBeenCalled(); expect(m.setup).not.toHaveBeenCalled();
  });

  it("binds readiness to the authenticated tenant and never invokes setup on GET", async () => {
    const response = await fetch(`${base}?tenantId=foreign`, { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(m.readiness).toHaveBeenCalledExactlyOnceWith({ tenantId: "authenticated-tenant", integrationId: id });
    expect(m.setup).not.toHaveBeenCalled();
  });

  it("rejects caller-selected callbacks, topics, foreign tenants and support impersonation before setup", async () => {
    for (const body of [{ callbackUrl: "https://unrelated.example/hook" }, { topics: ["orders/delete"] }, { tenantId: "foreign" }]) {
      expect((await fetch(`${base}/setup`, { method: "POST", headers, body: JSON.stringify(body) })).status).toBe(400);
    }
    expect((await fetch(`${base}/setup`, { method: "POST", headers: { ...headers, "x-support": "1" }, body: "{}" })).status).toBe(403);
    expect(m.setup).not.toHaveBeenCalled();
  });

  it("keeps partial setup truthful and audits topic outcomes without credentials", async () => {
    const response = await fetch(`${base}/setup`, { method: "POST", headers, body: "{}" });
    expect(response.status).toBe(200);
    expect((await response.json()).data.state).toBe("PARTIAL");
    expect(m.setup).toHaveBeenCalledExactlyOnceWith({ tenantId: "authenticated-tenant", integrationId: id, userId: "admin" });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ resource: "ShopifyWebhookSetup", resourceId: id, newValues: { state: "PARTIAL", topics: [{ topic: "orders/create", status: "CREATED" }] } }));
  });
});
