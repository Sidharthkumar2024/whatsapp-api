import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import router from "./campaigns.routes";

const mocks = vi.hoisted(() => ({
  templateFind: vi.fn(), createRecurring: vi.fn(), enforceCompliance: vi.fn(),
  campaignFind: vi.fn(), messageFind: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    whatsAppTemplate: { findFirst: mocks.templateFind },
    campaign: { findFirst: mocks.campaignFind },
    message: { findMany: mocks.messageFind },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/compliance.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/compliance.service")>(),
  enforceCompliance: mocks.enforceCompliance,
}));
vi.mock("../services/campaignRecurrence.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/campaignRecurrence.service")>(),
  createRecurringCampaign: mocks.createRecurring,
}));

let server: Server;
let url: string;
const ownerHeaders = { "x-test-role": UserRole.BUSINESS_ADMIN, "content-type": "application/json" };
const templateId = "c" + "a".repeat(24);
const groupId = "c" + "b".repeat(24);
const config = { frequency: "DAILY", totalRuns: 2, timeZone: "Asia/Kolkata" };

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    const userRole = req.get("x-test-role");
    if (userRole) Object.assign(req, { tenantId: "tenant-a", userId: "owner-a", userRole });
    next();
  });
  app.use("/api/v1/campaigns", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Campaign HTTP fixture did not start.");
  url = `http://127.0.0.1:${address.port}/api/v1/campaigns`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function create(scheduledFor: string, headers = ownerHeaders) {
  return fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Weekly briefing", templateId, audience: { groupIds: [groupId] }, scheduledFor, recurrence: config }),
  });
}

describe("recurring campaign opt-in", () => {
  it("defaults off and rejects a direct create when the feature is disabled", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "");
    const capabilities = await fetch(`${url}/capabilities`, { headers: ownerHeaders });
    expect(capabilities.headers.get("Cache-Control")).toBe("no-store");
    expect(await capabilities.json()).toEqual({ success: true, data: { recurrenceEnabled: false } });
    expect((await create(new Date(Date.now() + 60_000).toISOString())).status).toBe(403);
    expect(mocks.templateFind).not.toHaveBeenCalled();
    expect(mocks.createRecurring).not.toHaveBeenCalled();
  });

  it("denies the capability and create to agents even when enabled", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "true");
    const headers = { ...ownerHeaders, "x-test-role": UserRole.AGENT };
    expect((await fetch(`${url}/capabilities`, { headers })).status).toBe(403);
    expect((await create(new Date(Date.now() + 60_000).toISOString(), headers)).status).toBe(403);
    expect(mocks.createRecurring).not.toHaveBeenCalled();
  });

  it("passes only the authenticated tenant, normalized request and selected dates into series creation", async () => {
    vi.stubEnv("CAMPAIGN_RECURRENCE_ENABLED", "true");
    const capabilities = await fetch(`${url}/capabilities`, { headers: ownerHeaders });
    expect(await capabilities.json()).toEqual({ success: true, data: { recurrenceEnabled: true } });
    const first = new Date(Date.now() + 60_000);
    const { encodeCampaignRecurrence } = await import("../services/campaignRecurrence.service");
    const recurrence = {
      ...config, frequency: "DAILY" as const, seriesId: "a".repeat(24), runNumber: 1, stoppedAt: null, skippedAt: null,
    };
    mocks.templateFind.mockResolvedValue({ id: templateId, status: "APPROVED", bodyText: "Hello" });
    mocks.enforceCompliance.mockResolvedValue({ verdict: "PASS", mode: "AUTOPILOT" });
    mocks.createRecurring.mockResolvedValue({ id: "first", status: "SCHEDULED", runEvery: encodeCampaignRecurrence(recurrence) });
    const response = await create(first.toISOString());
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ success: true, data: { id: "first", recurrence } });
    expect(mocks.templateFind).toHaveBeenCalledWith({ where: { id: templateId, tenantId: "tenant-a" } });
    expect(mocks.createRecurring).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "tenant-a", templateId, targetContacts: JSON.stringify({ groupIds: [groupId] }) }),
      [first, new Date(first.getTime() + 24 * 60 * 60 * 1000)],
      config,
      expect.objectContaining({ userId: "owner-a" }),
    );
  });
});

describe("campaign delivery reporting", () => {
  it("denies agent reports and rejects an ID outside the signed-in tenant", async () => {
    const agent = { ...ownerHeaders, "x-test-role": UserRole.AGENT };
    expect((await fetch(`${url}/campaign-b/report`, { headers: agent })).status).toBe(403);
    expect((await fetch(`${url}/campaign-b/report.csv`, { headers: agent })).status).toBe(403);
    expect(mocks.campaignFind).not.toHaveBeenCalled();
    mocks.campaignFind.mockResolvedValue(null);
    expect((await fetch(`${url}/campaign-b/report`, { headers: ownerHeaders })).status).toBe(404);
    expect((await fetch(`${url}/campaign-b/report.csv`, { headers: ownerHeaders })).status).toBe(404);
    expect(mocks.campaignFind).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-a", id: "campaign-b" },
    }));
    expect(mocks.messageFind).not.toHaveBeenCalled();
  });

  it("paginates matching attempts and exports a formula-safe CSV in the same scope", async () => {
    mocks.campaignFind.mockResolvedValue({ id: "campaign-a", name: "Report" });
    const attempt = {
      id: "ca00000000000000000000000", status: "FAILED", createdAt: new Date("2026-01-02T01:00:00Z"),
      deliveredAt: null, readAt: null, failureReason: "Bad number, provider rejected it",
      conversation: { contact: { name: "=SUM(1,2)", phoneNumber: "+15550001234" } },
    };
    const attempts = Array.from({ length: 26 }, (_, index) => ({
      ...attempt, id: `c${String(99 - index).padStart(24, "0")}`,
    }));
    mocks.messageFind.mockResolvedValueOnce(attempts).mockResolvedValueOnce([attempts[25]]).mockResolvedValueOnce([attempt]);
    const headers = { ...ownerHeaders, "x-test-role": UserRole.TEAM_LEAD };
    const reportUrl = `${url}/campaign-a/report`;
    const filters = "search=555&status=FAILED";
    const response = await fetch(`${reportUrl}?${filters}`, { headers });
    const { data } = await response.json();
    expect(response.status).toBe(200);
    expect(data.rows).toHaveLength(25);
    expect(data.next).toBe(attempts[24].id);
    const second = await fetch(`${reportUrl}?${filters}&after=${data.next}`, { headers });
    expect((await second.json()).data).toMatchObject({ rows: [{ id: attempts[25].id }], next: null });
    expect(mocks.messageFind).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({ id: { lt: data.next }, direction: "OUTBOUND", campaign: { tenantId: "tenant-a" } }),
    }));
    const exportResponse = await fetch(`${reportUrl}.csv?${filters}`, { headers });
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.headers.get("Content-Disposition")).toContain("campaign-delivery.csv");
    expect(await exportResponse.text()).toContain(`"'=SUM(1,2)",'+15550001234,FAILED,2026-01-02T01:00:00.000Z,,,"Bad number, provider rejected it"`);
    expect(mocks.messageFind).toHaveBeenNthCalledWith(3, expect.objectContaining({
      where: expect.objectContaining({
        status: "FAILED", campaignId: "campaign-a", conversation: {
          tenantId: "tenant-a", contact: { tenantId: "tenant-a", OR: [
            { name: { contains: "555", mode: "insensitive" } }, { phoneNumber: { contains: "555" } },
          ] },
        },
      }),
    }));
  });
});
