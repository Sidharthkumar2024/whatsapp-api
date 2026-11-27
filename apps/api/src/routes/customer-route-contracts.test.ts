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
  reportInbox: vi.fn(),
  resolveWebhookHost: vi.fn(),
}));

vi.mock("node:dns/promises", () => ({ lookup: mocks.resolveWebhookHost }));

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
    webhookLog: { findFirst: async () => null, groupBy: async () => [] },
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
vi.mock("../services/reportsInbox.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/reportsInbox.service")>(),
  getInboxReport: mocks.reportInbox,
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
  mocks.resolveWebhookHost.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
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

  it("rejects unsafe webhook destinations on create and update", async () => {
    const headers = { "content-type": "application/json" };
    const create = (url: string) => fetch(base + "/webhooks", {
      method: "POST",
      headers,
      body: JSON.stringify({ url, events: ["MESSAGE_RECEIVED"] }),
    });
    expect((await create("https://[::ffff:7f00:1]/webhook")).status).toBe(400);
    expect(mocks.webhookCreate).not.toHaveBeenCalled();

    const created = await create("https://example.test/webhook");
    expect(created.status).toBe(201);
    const { data: webhook } = await created.json();
    mocks.resolveWebhookHost.mockResolvedValueOnce([{ address: "169.254.169.254", family: 4 }]);
    const patch = await fetch(`${base}/webhooks/${webhook.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ url: "https://rebound.example.test/webhook" }),
    });
    expect(patch.status).toBe(400);
    expect(mocks.webhookUpdate).not.toHaveBeenCalled();
    expect(storedWebhook?.url).toBe(webhook.url);
  });

  it("restricts workspace reports to Business Admin and Team Lead", async () => {
    const reportPaths = ["overview", "sla", "conversations", "team", "labels", "inbox", "inbox/export.csv", "csat", "bot"];
    const agentReports = await Promise.all(reportPaths.map((path) => fetch(`${base}/reports/${path}`, {
      headers: { "x-test-role": UserRole.AGENT },
    })));
    expect(agentReports.map((response) => response.status)).toEqual(reportPaths.map(() => 403));
    expect(mocks.reportOverview).not.toHaveBeenCalled();
    expect(mocks.reportInbox).not.toHaveBeenCalled();

    for (const role of [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD]) {
      const response = await fetch(base + "/reports/overview", { headers: { "x-test-role": role } });
      expect(response.status).toBe(200);
      expect((await response.json()).data).toMatchObject({ open: 2, unassigned: 1 });
    }
    expect(mocks.reportOverview).toHaveBeenCalledWith("tenant-a");
  });

  it("exports the same inbox metrics for the selected tenant, date range and number", async () => {
    const rows = [
      { inboxName: '=North, "Support"', conversations: 16, avgFirstResponseSeconds: 75, resolutionCount: 2 },
      { inboxName: "Archive", conversations: 0, avgFirstResponseSeconds: null, resolutionCount: 0 },
    ];
    const hourlyActivity = { timeZone: "UTC", counts: [{ weekday: 1, hour: 9, received: 3 }] };
    mocks.reportInbox.mockImplementation(async (tenantId: string, _since, _number, options) => ({
      rows: tenantId === "tenant-a" ? rows : [],
      hourlyActivity: options.includeActivity ? hourlyActivity : undefined,
    }));
    const header = "Inbox,No. of conversations,Avg First Response (seconds),Resolution Count\r\n";
    const query = "?days=30&wabaNumberId=primary&tenantId=tenant-b";
    const teamLead = { headers: { "x-test-role": UserRole.TEAM_LEAD } };
    const start = Date.now();
    const report = await fetch(base + "/reports/inbox" + query, teamLead);
    expect(report.status).toBe(200);
    expect((await report.json()).data).toEqual({ days: 30, rows, hourlyActivity });

    const csv = await fetch(base + "/reports/inbox/export.csv" + query, teamLead);
    const end = Date.now();
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(csv.headers.get("content-disposition")).toBe('attachment; filename="inbox-report-30-days.csv"');
    expect(csv.headers.get("cache-control")).toBe("private, no-store");
    expect(await csv.text()).toBe(header + '"\'=North, ""Support""",16,75,2\r\nArchive,0,,0\r\n');
    expect(mocks.reportInbox).toHaveBeenCalledTimes(2);
    const rangeMs = 30 * 86_400_000;
    for (const [index, [tenantId, since, wabaNumberId, options]] of mocks.reportInbox.mock.calls.entries()) {
      expect(tenantId).toBe("tenant-a");
      expect(wabaNumberId).toBe("primary");
      expect(since.getTime()).toBeGreaterThanOrEqual(start - rangeMs);
      expect(since.getTime()).toBeLessThanOrEqual(end - rangeMs);
      expect(options).toMatchObject({ includeActivity: index === 0, through: expect.any(Date) });
    }

    const otherTenant = await fetch(base + "/reports/inbox/export.csv", { headers: { "x-test-tenant": "tenant-b" } });
    expect(otherTenant.status).toBe(200);
    expect(otherTenant.headers.get("content-disposition")).toBe('attachment; filename="inbox-report-7-days.csv"');
    expect(await otherTenant.text()).toBe(header);
    expect(mocks.reportInbox).toHaveBeenLastCalledWith("tenant-b", expect.any(Date), undefined, expect.objectContaining({ includeActivity: false }));

    const invalid = await fetch(base + "/reports/inbox/export.csv?days=366", teamLead);
    expect(invalid.status).toBe(400);
    const ambiguousNumber = await fetch(base + "/reports/inbox?wabaNumberId=first&wabaNumberId=second", teamLead);
    expect(ambiguousNumber.status).toBe(400);
    expect(mocks.reportInbox).toHaveBeenCalledTimes(3);
  });
});
