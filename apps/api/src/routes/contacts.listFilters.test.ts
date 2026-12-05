import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import contacts from "./contacts.routes";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    contact: { count: mocks.count, findMany: mocks.findMany },
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/quota.service", () => ({}));
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchFlowTriggers: vi.fn(), tagsAdded: () => [] }));
vi.mock("../services/dripSequence.service", () => ({}));
vi.mock("../services/crmSync.service", () => ({ syncContactToCrms: vi.fn() }));
vi.mock("../services/webhook.service", () => ({ emitWebhookEvent: vi.fn() }));
vi.mock("../services/contactMerge.service", () => ({}));
vi.mock("../services/contactSheetPreview.service", () => ({}));
vi.mock("../middleware/redisRateLimit", () => ({ redisRateLimit: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { tenantId: "tenant-a", userId: "operator-a", userRole: UserRole.BUSINESS_ADMIN });
    next();
  });
  app.use("/contacts", contacts);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).end();
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/contacts`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.count.mockResolvedValue(0);
  mocks.findMany.mockResolvedValue([]);
});

describe("GET /contacts list filters", () => {
  it("combines search and lifecycle stage inside the caller's tenant", async () => {
    const res = await fetch(`${base}?search=priya&lifecycleStage=VIP`);
    expect(res.status).toBe(200);
    const where = mocks.findMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe("tenant-a");
    expect(where.lifecycleStage).toBe("VIP");
    expect(where.OR).toHaveLength(3);
    expect(mocks.count.mock.calls[0][0].where).toEqual(where);
  });

  it("leaves the stage out when no stage is chosen", async () => {
    await fetch(base);
    expect(mocks.findMany.mock.calls[0][0].where).not.toHaveProperty("lifecycleStage");
  });

  it("rejects an unknown stage", async () => {
    const res = await fetch(`${base}?lifecycleStage=EVERYONE`);
    expect(res.status).toBe(400);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });

  it.each(["INSTAGRAM", "FACEBOOK", "WEBCHAT", "CTWA", "WHATSAPP"])("filters %s contacts within the caller's tenant", async (source) => {
    const res = await fetch(`${base}?source=${source}&tenantId=tenant-b&tag=vip`);
    expect(res.status).toBe(200);
    const where = mocks.findMany.mock.calls[0][0].where;
    expect(where).toEqual({ tenantId: "tenant-a", source, tags: { has: "vip" }, mergedIntoId: null });
    expect(mocks.count.mock.calls[0][0].where).toEqual(where);
  });

  it("rejects an unknown source without querying contacts", async () => {
    const res = await fetch(`${base}?source=ANOTHER_CHANNEL`);
    expect(res.status).toBe(400);
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });
});
