import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import aiRoutes from "./ai.routes";

const mocks = vi.hoisted(() => ({
  findTenant: vi.fn(),
  draft: vi.fn(),
  feature: vi.fn(),
  limiterOptions: [] as Array<{ name: string; max: unknown; key?: (req: Request) => string }>,
}));

vi.mock("@nexaflow/db", async importOriginal => ({ ...await importOriginal<typeof import("@nexaflow/db")>(), prisma: { tenant: { findFirst: mocks.findTenant } } }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../middleware/redisRateLimit", () => ({
  redisRateLimit: (options: { name: string; max: unknown; key?: (req: Request) => string }) => {
    mocks.limiterOptions.push(options);
    return (_req: Request, _res: Response, next: NextFunction) => next();
  },
}));
vi.mock("../services/features.service", () => ({
  requireFeature: (name: string) => (_req: Request, _res: Response, next: NextFunction) => mocks.feature(name, next),
}));
vi.mock("../services/ai.service", () => ({}));
vi.mock("../services/aiCommand.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/aiCommand.service")>(),
  draftFromCommand: mocks.draft,
}));
vi.mock("../services/compliance.service", () => ({ ComplianceScope: { TEMPLATE: "TEMPLATE" } }));
vi.mock("../services/segment.service", () => ({}));
vi.mock("../services/audit.service", () => ({}));

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { tenantId: "tenant-a", userId: "user-a", userRole: req.get("x-role") ?? UserRole.BUSINESS_ADMIN });
    next();
  });
  app.use("/ai", aiRoutes);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).end();
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/ai/command`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.feature.mockImplementation((_name: string, next: NextFunction) => next());
  mocks.findTenant.mockResolvedValue({ name: "Cutz & Bangs" });
  mocks.draft.mockImplementation(async (_t: string, _b: string, _p: string, kind: string) => ({ kind, draft: { title: "t", message: "m", audienceHint: "" } }));
});

const post = (body: unknown, role?: string) => fetch(base, {
  method: "POST",
  headers: { "content-type": "application/json", ...(role ? { "x-role": role } : {}) },
  body: JSON.stringify(body),
});

describe("POST /ai/command", () => {
  it("drafts for the caller's own tenant with its name", async () => {
    const res = await post({ prompt: "Diwali offer: 20% off haircuts" });
    expect(res.status).toBe(200);
    expect((await res.json()).data.kind).toBe("broadcast");
    expect(mocks.findTenant).toHaveBeenCalledWith({ where: { id: "tenant-a" }, select: { name: true } });
    expect(mocks.draft).toHaveBeenCalledWith("tenant-a", "Cutz & Bangs", "Diwali offer: 20% off haircuts", "broadcast");
    expect(mocks.feature).toHaveBeenCalledWith("aiStudio", expect.any(Function));
  });

  it("hands chatbot requests back without a model call", async () => {
    const res = await post({ prompt: "Build a chatbot that books haircuts" });
    expect(await res.json()).toEqual({ success: true, data: { kind: "flow", prompt: "Build a chatbot that books haircuts" } });
    expect(mocks.draft).not.toHaveBeenCalled();
  });

  it("applies the permission of the screen the draft is for", async () => {
    // Agents reply in chats but cannot create campaigns.
    expect((await post({ prompt: "Promo for our new spa", kind: "broadcast" }, UserRole.AGENT)).status).toBe(403);
    expect((await post({ prompt: "Reply about parking", kind: "quick_reply" }, UserRole.AGENT)).status).toBe(200);
    expect(mocks.draft).toHaveBeenCalledTimes(1);
  });

  it("stops before drafting when the AI feature is off", async () => {
    mocks.feature.mockImplementation((_name: string, next: NextFunction) => next(new ApiError("FORBIDDEN", 403, "off")));
    expect((await post({ prompt: "Diwali offer" })).status).toBe(403);
    expect(mocks.draft).not.toHaveBeenCalled();
  });

  it("rejects short, long or unknown input", async () => {
    expect((await post({ prompt: "hi" })).status).toBe(400);
    expect((await post({ prompt: "x".repeat(1001) })).status).toBe(400);
    expect((await post({ prompt: "Diwali offer", kind: "email" })).status).toBe(400);
    expect((await post({ prompt: "Diwali offer", send: true })).status).toBe(400);
  });

  it("limits each tenant to ten drafts a minute", () => {
    const limiter = mocks.limiterOptions.find((o) => o.name === "ai-command");
    expect(limiter?.max).toBe(10);
    expect(limiter?.key?.({ tenantId: "tenant-a" } as unknown as Request)).toBe("tenant:tenant-a");
  });
});
