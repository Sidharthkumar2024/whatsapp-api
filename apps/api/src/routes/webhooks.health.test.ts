import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import webhooks from "./webhooks.routes";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  groupBy: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    webhook: { findMany: mocks.findMany },
    webhookLog: { findFirst: mocks.findFirst, groupBy: mocks.groupBy },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/webhook.service", () => ({ retryWebhookDelivery: vi.fn(), sendTestWebhook: vi.fn() }));
vi.mock("../lib/ssrfGuard", () => ({ resolvePublicWebhookDestination: vi.fn() }));

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { tenantId: "tenant-a", userId: "admin-a", userRole: UserRole.BUSINESS_ADMIN });
    next();
  });
  app.use("/webhooks", webhooks);
  app.use((_error: unknown, _req: Request, res: Response, _next: NextFunction) => { res.status(500).end(); });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/webhooks`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => vi.clearAllMocks());

describe("GET /webhooks health", () => {
  it("adds health from the tenant's own endpoints only", async () => {
    mocks.findMany.mockResolvedValue([{ id: "wh-ok", url: "https://a.example/hook" }, { id: "wh-bad", url: "https://b.example/hook" }]);
    mocks.findFirst.mockImplementation(async ({ where }) => where.webhookId === "wh-ok"
      ? { createdAt: new Date("2026-11-27T06:00:00.000Z"), statusCode: 200 }
      : { createdAt: new Date("2026-11-27T05:00:00.000Z"), statusCode: 503 });
    mocks.groupBy.mockImplementation(async ({ where }) => where.statusCode
      ? [{ webhookId: "wh-ok", _count: { _all: 8 } }]
      : [{ webhookId: "wh-ok", _count: { _all: 8 } }, { webhookId: "wh-bad", _count: { _all: 4 } }]);

    const res = await fetch(base);
    expect(res.status).toBe(200);
    const { data } = await res.json() as { data: Array<{ id: string; health: { status: string; delivered24h: number; failed24h: number } }> };

    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a" } }));
    for (const call of mocks.groupBy.mock.calls) expect(call[0].where.webhookId).toEqual({ in: ["wh-ok", "wh-bad"] });
    expect(data[0].health).toMatchObject({ status: "HEALTHY", delivered24h: 8, failed24h: 0 });
    expect(data[1].health).toMatchObject({ status: "FAILING", delivered24h: 0, failed24h: 4 });
  });

  it("reads no logs when the tenant has no webhooks", async () => {
    mocks.findMany.mockResolvedValue([]);
    const res = await fetch(base);
    expect(await res.json()).toEqual({ success: true, data: [] });
    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.groupBy).not.toHaveBeenCalled();
  });
});
