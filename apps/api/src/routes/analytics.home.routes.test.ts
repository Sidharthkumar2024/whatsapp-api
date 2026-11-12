import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  findNumber: vi.fn(), queryRaw: vi.fn(), findCampaigns: vi.fn(), features: vi.fn(),
}));
vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prismaRead: {
    wabaNumber: { findFirst: fixture.findNumber },
    campaign: { findMany: fixture.findCampaigns },
    $queryRaw: fixture.queryRaw,
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { userId: "user-a", tenantId: "tenant-a", userRole: req.get("X-Test-Role") ?? "BUSINESS_ADMIN" });
    next();
  },
}));
vi.mock("../services/features.service", () => ({ getUserFeatures: fixture.features }));
vi.mock("../services/analyticsSummary.service", () => ({ getPlatformSummary: vi.fn(), getTenantSummary: vi.fn() }));
vi.mock("../services/analyticsReportSchedule.service", () => ({
  getReportScheduleForContext: vi.fn(), runReportScheduleNow: vi.fn(), saveReportScheduleForContext: vi.fn(),
}));

const { default: router } = await import("./analytics.routes");
let server: Server;
let url: string;
const sampleCampaign = { id: "campaign-1", name: "Welcome campaign", status: "COMPLETED", sentCount: 5, deliveredCount: 4, readCount: 2 };

beforeAll(async () => {
  const app = express();
  app.use("/analytics", router);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) =>
    res.status(err instanceof ApiError ? err.statusCode : 400).json({ error: err.message }));
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Analytics test server did not start.");
  url = `http://127.0.0.1:${address.port}/analytics/home`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  fixture.features.mockResolvedValue({ campaigns: true });
  fixture.findCampaigns.mockResolvedValue([sampleCampaign]);
  fixture.queryRaw.mockImplementation(async (parts: TemplateStringsArray) => parts.join("").includes('FROM "Message"')
    ? [{ day: new Date().toISOString().slice(0, 10), sent: 9n, delivered: 7n, read: 3n, received: 6n }]
    : [{ open: 4n, unassigned: 3n, started: 8n, closed: 2n, medianFirstResponseSeconds: 11.5 }]);
});

const getHome = (query = "", role = "BUSINESS_ADMIN") => fetch(url + query, { headers: { "X-Test-Role": role } });

describe("Home WhatsApp analytics", () => {
  it("verifies tenant ownership and attributes legacy rows only to the primary selection", async () => {
    fixture.findNumber.mockResolvedValue({ id: "primary", isPrimary: true, label: "Sales", displayPhoneNumber: "+12025550101" });
    const response = await getHome("?wabaNumberId=primary");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const { data } = await response.json();
    expect(data.days).toHaveLength(14);
    expect(data.days[0]).toMatchObject({ sent: 0, delivered: 0, read: 0, received: 0 });
    expect(data).toMatchObject({
      scope: { numberId: "primary", label: "Sales", phone: "+12025550101" },
      period: { timeZone: "UTC" },
      totals: { sent: 9, delivered: 7, read: 3, received: 6 },
      conversations: { open: 4, unassigned: 3, started: 8, closed: 2, medianFirstResponseSeconds: 11.5 },
      recentCampaigns: [sampleCampaign],
    });
    expect(fixture.findNumber).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "primary", tenantId: "tenant-a" } }));
    expect(fixture.queryRaw.mock.calls.every((call) => call.some((arg) => arg?.sql?.includes('OR c."wabaNumberId" IS NULL')))).toBe(true);
    expect(fixture.queryRaw.mock.calls[0].some((arg) => arg?.sql?.includes('m."campaignId" IS NULL'))).toBe(true);
    expect(fixture.queryRaw.mock.calls.every((call) => call.some((arg) => arg?.sql?.includes("AT TIME ZONE 'UTC'")))).toBe(true);
    expect(fixture.findCampaigns).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a" }, take: 5 }));
  });

  it("rejects a foreign number, and does not broaden a secondary number to legacy rows", async () => {
    fixture.findNumber.mockResolvedValueOnce(null);
    expect((await getHome("?wabaNumberId=foreign")).status).toBe(404);
    expect(fixture.queryRaw).not.toHaveBeenCalled();
    fixture.findNumber.mockResolvedValueOnce({ id: "secondary", isPrimary: false });
    expect((await getHome("?wabaNumberId=secondary")).status).toBe(200);
    expect(fixture.queryRaw.mock.calls.every((call) => call.some((arg) =>
      Array.isArray(arg?.values) && arg.values.includes("secondary") && !arg.sql.includes('OR c."wabaNumberId" IS NULL'),
    ))).toBe(true);
  });

  it("keeps Agents out and enforces number and campaigns permission scope for Team Leads", async () => {
    expect((await getHome("", "AGENT")).status).toBe(403);
    expect((await getHome("?wabaNumberId=primary", "TEAM_LEAD")).status).toBe(403);
    expect(fixture.queryRaw).not.toHaveBeenCalled();
    fixture.features.mockResolvedValueOnce({ campaigns: false });
    const response = await getHome("", "TEAM_LEAD");
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ scope: null, recentCampaigns: null });
    expect(fixture.findCampaigns).not.toHaveBeenCalled();
    expect(fixture.findNumber).not.toHaveBeenCalled();
    expect(fixture.features).toHaveBeenCalledWith("tenant-a", "user-a");
    expect(fixture.queryRaw.mock.calls[0].some((arg) => arg?.sql?.includes('m."campaignId" IS NOT NULL'))).toBe(true);
  });
});
