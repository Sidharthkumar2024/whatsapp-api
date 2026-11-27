import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { FlowTemplate, Prisma } from "@nexaflow/db";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import adminRouter from "./admin-chatbot-starters.routes";
import customerRouter from "./flow-templates.routes";
import { PlatformCapabilities, platformCapabilityForRequest, requireRole } from "../middleware/rbac";

const db = vi.hoisted(() => ({
  findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(),
  createFlow: vi.fn(), transaction: vi.fn(), audit: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: {
    flowTemplate: { findFirst: db.findFirst, findMany: db.findMany },
    chatbotFlow: { create: db.createFlow },
    $transaction: db.transaction,
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const role = req.get("x-fixture-role");
    if (!role) return next(new ApiError("UNAUTHORIZED", 401, "Authentication required."));
    req.userId = "fixture-user";
    req.userRole = role as UserRole;
    req.tenantId = req.get("x-fixture-tenant");
    req.platformRole = req.get("x-fixture-platform-role");
    req.impersonating = req.get("x-fixture-support") === "true";
    next();
  },
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: db.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/flowTemplateInstaller.service", () => ({}));

const id = "cm2starter0000000000000001";
const input = {
  name: "Booking reply", industry: "salon", description: "Booking enquiries",
  message: "Thanks for asking about your appointment.", trigger: "keyword", triggerKeywords: ["book"],
};
const admin = "/api/v1/admin/chatbot-starters";
const customer = "/api/v1/flow-templates";
const originalTime = new Date("2026-11-21T03:00:00Z");
const editedTime = new Date("2026-11-21T03:01:00Z");
let record: FlowTemplate | null;
let server: Server;
let base: string;

function matches(where: Prisma.FlowTemplateWhereInput) {
  return record !== null &&
    (where.isPublic === undefined || where.isPublic === record.isPublic) &&
    (where.id === undefined || where.id === record.id) &&
    (typeof where.slug !== "string" || where.slug === record.slug) &&
    (typeof where.slug !== "object" || !where.slug.startsWith || record.slug.startsWith(where.slug.startsWith));
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(admin, requireAuth, requireRole(UserRole.SUPER_ADMIN), adminRouter);
  app.use(customer, customerRouter);
  app.use((error: ApiError | ZodError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Chatbot starter fixture did not start.");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  record = null;
  db.create.mockImplementation(async ({ data }) => {
    record = { ...data, id, createdAt: originalTime, updatedAt: originalTime };
    return record;
  });
  db.findMany.mockImplementation(async ({ where }) => matches(where) ? [record] : []);
  db.findFirst.mockImplementation(async ({ where }) => matches(where) ? record : null);
  db.findUnique.mockImplementation(async () => record);
  db.update.mockImplementation(async ({ where, data }) => {
    if (!record || !matches(where) || where.updatedAt !== record.updatedAt) return { count: 0 };
    record = { ...record, ...data, updatedAt: editedTime };
    return { count: 1 };
  });
  db.transaction.mockImplementation((callback) => callback({
    flowTemplate: { create: db.create, findFirst: db.findFirst, updateMany: db.update, findUniqueOrThrow: db.findUnique },
  }));
  db.createFlow.mockImplementation(async ({ data }) => ({ id: "fixture-flow", ...data }));
});

function request(path: string, options: { method?: string; body?: unknown; role?: string; support?: boolean; userRole?: UserRole } = {}) {
  return fetch(`${base}${path}`, {
    method: options.method,
    headers: {
      "content-type": "application/json", "x-fixture-role": options.userRole ?? UserRole.SUPER_ADMIN,
      "x-fixture-platform-role": options.role ?? "OPERATIONS", "x-fixture-support": String(Boolean(options.support)),
      "x-fixture-tenant": "fixture-tenant",
    },
    body: JSON.stringify(options.body),
  });
}

it("publishes only an explicit reviewed revision and installs an inactive customer draft", async () => {
  const created = await request(admin, { method: "POST", body: input });
  expect(created.status).toBe(201);
  expect((await created.json()).data).toMatchObject({ id, published: false, updatedAt: originalTime.toISOString() });
  const slug = record?.slug;
  expect(slug).toMatch(/^admin-chatbot-/);
  const customerOptions = { userRole: UserRole.BUSINESS_ADMIN };
  expect((await request(`${customer}/${slug}`, customerOptions)).status).toBe(404);
  expect(db.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, userId: "fixture-user", action: "CREATE" }), expect.anything());

  const edited = await request(`${admin}/${id}`, { method: "PATCH", body: { ...input, expectedUpdatedAt: originalTime.toISOString(), message: "Your booking team will reply soon." } });
  expect(edited.status).toBe(200);
  const publish = (time: Date) => request(`${admin}/${id}/publish`, { method: "POST", body: { expectedUpdatedAt: time.toISOString() } });
  expect((await publish(originalTime)).status).toBe(409);
  expect((await request(`${customer}/${slug}`, customerOptions)).status).toBe(404);
  expect((await publish(editedTime)).status).toBe(200);
  expect((await publish(editedTime)).status).toBe(200);
  expect(db.audit).toHaveBeenCalledTimes(3);
  expect(db.audit).toHaveBeenLastCalledWith(expect.objectContaining({ newValues: expect.objectContaining({ published: true }) }), expect.anything());

  const installed = await request(`${customer}/${slug}/install`, { ...customerOptions, method: "POST", body: {} });
  expect(installed.status).toBe(201);
  const data = db.createFlow.mock.calls[0][0].data;
  expect(data).toMatchObject({ tenantId: "fixture-tenant", isActive: false, isPublished: false, trigger: "keyword", triggerKeywords: ["book"] });
  expect(JSON.parse(data.nodes)).toEqual([
    { id: "start", type: "START", isEntry: true, config: {}, next: "reply" },
    { id: "reply", type: "MESSAGE", config: { text: "Your booking team will reply soon." }, next: "end" },
    { id: "end", type: "END", config: {} },
  ]);
});

it("rejects writes by viewers and support sessions, and refuses arbitrary graph or publish fields", async () => {
  expect((await request(admin, { role: "AUDITOR" })).status).toBe(200);
  expect((await request(admin, { role: "AUDITOR", method: "POST", body: input })).status).toBe(403);
  expect((await request(admin, { support: true, method: "POST", body: input })).status).toBe(403);
  expect((await request(admin, { userRole: UserRole.BUSINESS_ADMIN })).status).toBe(403);
  expect((await request(admin, { method: "POST", body: { ...input, isPublic: true, definition: { nodes: [] } } })).status).toBe(400);
  expect((await request(admin, { method: "POST", body: { ...input, triggerKeywords: ["Book", "book"] } })).status).toBe(400);
  expect(db.create).not.toHaveBeenCalled();
});

it("classifies shared starter mutations as existing tenant operations rather than owner-only unknown actions", () => {
  for (const [method, path] of [["POST", admin], ["PATCH", `${admin}/${id}`], ["POST", `${admin}/${id}/publish`]]) {
    expect(platformCapabilityForRequest(method, path)).toBe(PlatformCapabilities.TENANT_MUTATE);
  }
});
