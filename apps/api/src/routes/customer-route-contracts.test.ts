import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import contacts from "./contacts.routes";
import publicApi from "./public-api.routes";
import reports from "./reports.routes";
import webhooks from "./webhooks.routes";

const mocks = vi.hoisted(() => ({
  contactCount: vi.fn(),
  contactList: vi.fn(),
  webhookCreate: vi.fn(),
  webhookDelete: vi.fn(),
  webhookFind: vi.fn(),
  webhookList: vi.fn(),
  webhookUpdate: vi.fn(),
  reportOverview: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    contact: { count: mocks.contactCount, findMany: mocks.contactList },
    webhook: {
      create: mocks.webhookCreate,
      delete: mocks.webhookDelete,
      findFirst: mocks.webhookFind,
      findMany: mocks.webhookList,
      update: mocks.webhookUpdate,
    },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../middleware/apiKeyAuth", () => ({
  requireApiKey: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/reportsOverview.service", () => ({
  getConversationOverview: mocks.reportOverview,
}));

const contactsByTenant = [
  { id: "opted-in", tenantId: "tenant-a", optedOut: false, mergedIntoId: null },
  { id: "opted-out", tenantId: "tenant-a", optedOut: true, mergedIntoId: null },
  { id: "alias", tenantId: "tenant-a", optedOut: false, mergedIntoId: "opted-in" },
  { id: "other-tenant", tenantId: "tenant-b", optedOut: false, mergedIntoId: null },
];

type Contact = (typeof contactsByTenant)[number];
type Selection = Record<string, boolean>;

function matchingContacts(where: Partial<Contact>) {
  return contactsByTenant.filter((row) => Object.entries(where).every(
    ([field, value]) => row[field as keyof Contact] === value,
  ));
}

function project(row: Record<string, unknown>, select?: Selection) {
  return select
    ? Object.fromEntries(Object.entries(row).filter(([field]) => select[field]))
    : row;
}

let server: Server;
let base: string;
let storedWebhook: Record<string, unknown> | null;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      tenantId: req.get("x-test-tenant") ?? "tenant-a",
      userId: "operator-a",
      userRole: req.get("x-test-role") ?? UserRole.BUSINESS_ADMIN,
    });
    next();
  });
  app.use("/contacts", contacts);
  app.use("/public", publicApi);
  app.use("/reports", reports);
  app.use("/webhooks", webhooks);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).end();
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  storedWebhook = null;
  mocks.contactCount.mockImplementation(async ({ where }) => matchingContacts(where).length);
  mocks.contactList.mockImplementation(async ({ where }) => matchingContacts(where));
  mocks.webhookCreate.mockImplementation(async ({ data, select }) => {
    storedWebhook = { id: "webhook-a", ...data };
    return project(storedWebhook, select);
  });
  mocks.webhookFind.mockImplementation(async ({ where, select }) => (
    storedWebhook && storedWebhook.tenantId === where.tenantId && storedWebhook.id === where.id
      ? project(storedWebhook, select)
      : null
  ));
  mocks.webhookList.mockImplementation(async ({ where, select }) => (
    storedWebhook && storedWebhook.tenantId === where.tenantId ? [project(storedWebhook, select)] : []
  ));
  mocks.webhookUpdate.mockImplementation(async ({ data, select }) => {
    storedWebhook = { ...storedWebhook, ...data };
    return project(storedWebhook, select);
  });
  mocks.webhookDelete.mockImplementation(async () => { storedWebhook = null; });
  mocks.reportOverview.mockResolvedValue({ open: 2, unassigned: 1, unattended: 0, pending: 0 });
});

async function contactIds(path: string) {
  const response = await fetch(base + path);
  expect(response.status).toBe(200);
  const { data, pagination } = await response.json();
  expect(pagination.total).toBe(data.length);
  return data.map((row: Contact) => row.id);
}

describe("customer API contracts", () => {
  it.each([
    ["/contacts", ["opted-in"]],
    ["/public/contacts", ["opted-in", "alias"]],
  ])("interprets explicit true and false for %s", async (path, optedIn) => {
    expect(await contactIds(path + "?optedOut=false")).toEqual(optedIn);
    expect(await contactIds(path + "?optedOut=true")).toEqual(["opted-out"]);
    expect((await fetch(base + path + "?optedOut=no")).status).toBe(400);
  });

  it("includes merged contacts only when explicitly requested", async () => {
    expect(await contactIds("/contacts")).toEqual(["opted-in", "opted-out"]);
    expect(await contactIds("/contacts?includeMerged=false")).toEqual(["opted-in", "opted-out"]);
    expect(await contactIds("/contacts?includeMerged=true")).toEqual(["opted-in", "opted-out", "alias"]);
  });

  it("returns the webhook signing secret only when created and leaves it intact", async () => {
    const created = await fetch(base + "/webhooks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.test/webhook", events: ["MESSAGE_RECEIVED"] }),
    });
    expect(created.status).toBe(201);
    const { data: webhook } = await created.json();
    expect(webhook.secret).toMatch(/^[a-f0-9]{48}$/);

    const list = await fetch(base + "/webhooks");
    expect(list.status).toBe(200);
    const { data: items } = await list.json();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: webhook.id, url: webhook.url, isActive: true });
    expect(items[0]).not.toHaveProperty("secret");

    const patch = (tenantId: string) => fetch(`${base}/webhooks/${webhook.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-test-tenant": tenantId },
      body: JSON.stringify({ isActive: false }),
    });
    expect((await patch("tenant-b")).status).toBe(404);
    const updated = await patch("tenant-a");
    expect(updated.status).toBe(200);
    const { data } = await updated.json();
    expect(data).toMatchObject({ id: webhook.id, isActive: false });
    expect(data).not.toHaveProperty("secret");
    expect(storedWebhook?.secret).toBe(webhook.secret);

    const deleted = await fetch(`${base}/webhooks/${webhook.id}`, { method: "DELETE" });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true, data: null });
    expect(storedWebhook).toBeNull();
  });

  it("restricts workspace reports to Business Admin and Team Lead", async () => {
    const reportPaths = ["overview", "sla", "conversations", "team", "labels", "inbox", "csat", "bot"];
    const agentReports = await Promise.all(reportPaths.map((path) => fetch(`${base}/reports/${path}`, {
      headers: { "x-test-role": UserRole.AGENT },
    })));
    expect(agentReports.map((response) => response.status)).toEqual(reportPaths.map(() => 403));
    expect(mocks.reportOverview).not.toHaveBeenCalled();

    for (const role of [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD]) {
      const response = await fetch(base + "/reports/overview", { headers: { "x-test-role": role } });
      expect(response.status).toBe(200);
      expect((await response.json()).data).toMatchObject({ open: 2, unassigned: 1 });
    }
    expect(mocks.reportOverview).toHaveBeenCalledWith("tenant-a");
  });
});
