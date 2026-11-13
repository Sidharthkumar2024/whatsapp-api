import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import contacts from "./contacts.routes";

const mocks = vi.hoisted(() => ({
  emitWebhook: vi.fn(),
  updateMany: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  logAudit: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
  sharedPreview: vi.fn(),
  privatePreview: vi.fn(),
  privateFeature: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { contact: { updateMany: mocks.updateMany, findFirst: mocks.findFirst, update: mocks.update } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.logAudit, extractRequestMeta: () => ({}) }));
vi.mock("../services/quota.service", () => ({}));
vi.mock("../services/flow/flowTrigger.service", () => ({
  dispatchFlowTriggers: mocks.dispatchFlowTriggers,
  tagsAdded: () => [],
}));
vi.mock("../services/dripSequence.service", () => ({}));
vi.mock("../services/crmSync.service", () => ({ syncContactToCrms: vi.fn() }));
vi.mock("../services/webhook.service", () => ({ emitWebhookEvent: mocks.emitWebhook }));
vi.mock("../services/contactMerge.service", () => ({}));
vi.mock("../services/contactSheetPreview.service", () => ({ previewPublicContactSheet: mocks.sharedPreview, previewConnectedContactSheet: mocks.privatePreview }));
vi.mock("../middleware/redisRateLimit", () => ({ redisRateLimit: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => mocks.privateFeature(next) }));

const timestamp = new Date("2026-11-09T07:00:00.000Z");
const confirmed = { consentConfirmed: true, expectedOptedOutAt: timestamp.toISOString() };

let server: Server;
let base: string;
let previewUrl: string;
let contact: {
  id: string;
  tenantId: string;
  optedOut: boolean;
  optedOutAt: Date | null;
  tags: string[];
};

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      tenantId: req.get("x-test-tenant") ?? "tenant-a",
      userId: "operator-a",
      userRole: req.get("x-test-role") ?? UserRole.BUSINESS_ADMIN,
      impersonating: req.get("x-test-impersonating") === "true",
    });
    next();
  });
  app.use("/contacts", contacts);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).end();
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/contacts/contact-a`;
  previewUrl = `http://127.0.0.1:${address.port}/contacts/google-sheets/preview`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  contact = { id: "contact-a", tenantId: "tenant-a", optedOut: true, optedOutAt: timestamp, tags: [] };
  mocks.findFirst.mockImplementation(async ({ where }) =>
    where.id === contact.id && where.tenantId === contact.tenantId ? { ...contact } : null,
  );
  mocks.updateMany.mockImplementation(async ({ where, data }) => {
    if (
      where.id !== contact.id || where.tenantId !== contact.tenantId ||
      where.optedOut !== contact.optedOut ||
      where.optedOutAt?.getTime() !== contact.optedOutAt?.getTime()
    ) return { count: 0 };
    contact = { ...contact, ...data };
    return { count: 1 };
  });
  mocks.update.mockImplementation(async ({ data }) => {
    contact = { ...contact, ...data };
    return contact;
  });
});

function recordOptIn(body: unknown = confirmed, headers: Record<string, string> = {}) {
  return fetch(`${base}/opt-in`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("contact sheet preview authorization", () => {
  const spreadsheetUrl = "https://docs.google.com/spreadsheets/d/example_sheet_123456/edit";
  const integrationId = "c1234567890123456789012345";
  const rows = [["Name", "Phone"], ["Pat", "+12025550101"]];
  const preview = (body: unknown, headers: Record<string, string> = {}) => fetch(previewUrl, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  });

  it("requires CONTACT_IMPORT, allows shared previews for team leads, and never writes contacts", async () => {
    mocks.sharedPreview.mockResolvedValue({ rows });
    expect((await preview({ spreadsheetUrl }, { "x-test-role": UserRole.AGENT })).status).toBe(403);
    const response = await preview({ spreadsheetUrl }, { "x-test-role": UserRole.TEAM_LEAD });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ success: true, data: { rows } });
    expect(mocks.sharedPreview).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("also requires private integration access and blocks impersonation before reading the workbook", async () => {
    mocks.privateFeature.mockImplementation((next) => next());
    mocks.privatePreview.mockResolvedValue({ rows });
    expect((await preview({ integrationId }, { "x-test-role": UserRole.TEAM_LEAD })).status).toBe(403);
    expect((await preview({ integrationId }, { "x-test-impersonating": "true" })).status).toBe(403);
    expect((await preview({ integrationId, range: "Contacts!A1:B20" }, { "x-test-tenant": "workspace-b" })).status).toBe(200);
    expect(mocks.privatePreview).toHaveBeenCalledTimes(1);
    expect(mocks.privatePreview).toHaveBeenCalledWith("workspace-b", integrationId, "Contacts!A1:B20");
  });
});

describe("operator-confirmed contact opt-in", () => {
  it("records a tenant-scoped transition once across concurrent requests and replays", async () => {
    const results = await Promise.all([recordOptIn(), recordOptIn()]);
    expect(results.map((response) => response.status)).toEqual([200, 200]);
    const bodies = await Promise.all(results.map((response) => response.json()));
    expect(bodies.map((body) => body.data.changed).sort()).toEqual([false, true]);
    expect((await (await recordOptIn()).json()).data.changed).toBe(false);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "contact-a", tenantId: "tenant-a", optedOut: true, optedOutAt: timestamp },
      data: { optedOut: false, optedOutAt: null, optedInAt: expect.any(Date), optInSource: "manual" },
    });
    expect(mocks.logAudit).toHaveBeenCalledOnce();
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-a",
      userId: "operator-a",
      resourceId: "contact-a",
      newValues: { optedOut: false, optedOutAt: null, consentConfirmed: true },
    }));
    expect(mocks.dispatchFlowTriggers).toHaveBeenCalledOnce();
    expect(mocks.dispatchFlowTriggers).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      contactId: "contact-a",
      trigger: "opt_in",
      initialVars: { consentSource: "operator_confirmation" },
    });
  });

  it("rejects a stale replay after the contact opts out again", async () => {
    expect((await recordOptIn()).status).toBe(200);
    contact.optedOut = true;
    contact.optedOutAt = new Date("2026-11-09T07:01:00.000Z");
    expect((await recordOptIn()).status).toBe(409);
    expect(contact.optedOut).toBe(true);
    expect(mocks.dispatchFlowTriggers).toHaveBeenCalledOnce();
  });

  it("supports a legacy opt-out with no timestamp", async () => {
    contact.optedOutAt = null;
    expect((await recordOptIn({ consentConfirmed: true, expectedOptedOutAt: null })).status).toBe(200);
    expect(contact.optedOut).toBe(false);
    expect(mocks.dispatchFlowTriggers).toHaveBeenCalledOnce();
  });

  it("blocks missing confirmation, agent access, and foreign-tenant contact IDs", async () => {
    expect((await recordOptIn({ ...confirmed, consentConfirmed: false })).status).toBe(400);
    expect((await recordOptIn(confirmed, { "x-test-role": UserRole.AGENT })).status).toBe(403);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect((await recordOptIn(confirmed, { "x-test-tenant": "tenant-b" })).status).toBe(404);
    expect(contact.optedOut).toBe(true);
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("does not emit opt-in for a legacy contact PATCH", async () => {
    expect((await fetch(base, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ optedOut: false }),
    })).status).toBe(200);
    expect(contact.optedOut).toBe(false);
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });
});
