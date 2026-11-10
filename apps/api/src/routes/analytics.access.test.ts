import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import analytics from "./analytics.routes";

const mocks = vi.hoisted(() => ({
  platformSummary: vi.fn(),
  tenantSummary: vi.fn(),
  getSchedule: vi.fn(),
  saveSchedule: vi.fn(),
  runSchedule: vi.fn(),
}));

vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    const role = req.get("x-test-role");
    if (role) Object.assign(req, {
      userId: "actor",
      userRole: role,
      platformRole: req.get("x-test-platform-role"),
      tenantId: role === "SUPER_ADMIN" ? null : "tenant-a",
    });
    next();
  },
}));
vi.mock("../services/analyticsSummary.service", () => ({
  getPlatformSummary: mocks.platformSummary,
  getTenantSummary: mocks.tenantSummary,
}));
vi.mock("../services/analyticsReportSchedule.service", () => ({
  getReportScheduleForContext: mocks.getSchedule,
  saveReportScheduleForContext: mocks.saveSchedule,
  runReportScheduleNow: mocks.runSchedule,
}));

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/analytics", analytics);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/api/v1/analytics`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.platformSummary.mockResolvedValue({ scope: "platform", totals: { tenants: 2 } });
  mocks.tenantSummary.mockResolvedValue({ scope: "tenant", tenantId: "tenant-a", totals: { contacts: 3 } });
  mocks.getSchedule.mockResolvedValue(null);
  mocks.saveSchedule.mockResolvedValue({ id: "schedule-a" });
  mocks.runSchedule.mockResolvedValue({ id: "schedule-a" });
});

const schedule = { enabled: true, recipientEmail: "reports@example.test", frequency: "WEEKLY", format: "CSV" };
const requests = [
  ["GET", "/summary"],
  ["GET", "/export.csv"],
  ["GET", "/export.pdf"],
  ["GET", "/report-schedule"],
  ["PUT", "/report-schedule"],
  ["POST", "/report-schedule/run-now"],
] as const;

function request(method: string, path: string, role?: UserRole, platformRole?: string) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(role && { "x-test-role": role }),
      ...(platformRole && { "x-test-platform-role": platformRole }),
      ...(method === "PUT" && { "content-type": "application/json" }),
    },
    body: method === "PUT" ? JSON.stringify(schedule) : undefined,
  });
}

describe("analytics HTTP access", () => {
  it.each(requests)("blocks signed-out users and Agents at %s %s", async (method, path) => {
    expect((await request(method, path)).status).toBe(401);
    expect((await request(method, path, UserRole.AGENT)).status).toBe(403);
    for (const operation of Object.values(mocks)) expect(operation).not.toHaveBeenCalled();
  });

  it("keeps a Team Lead's summary and export on the authenticated account", async () => {
    const summary = await request("GET", "/summary?tenantId=tenant-b", UserRole.TEAM_LEAD);
    expect(await summary.json()).toMatchObject({ data: { scope: "tenant", tenantId: "tenant-a" } });
    const csv = await request("GET", "/export.csv?tenantId=tenant-b", UserRole.TEAM_LEAD);
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain("Totals,contacts,3");
    expect(mocks.tenantSummary.mock.calls).toEqual([["tenant-a"], ["tenant-a"]]);
    expect(mocks.platformSummary).not.toHaveBeenCalled();
  });

  it("allows a platform auditor to read reports and only the platform owner to save and send", async () => {
    expect((await request("GET", "/summary", UserRole.SUPER_ADMIN, "AUDITOR")).status).toBe(200);
    expect((await request("GET", "/report-schedule", UserRole.SUPER_ADMIN, "AUDITOR")).status).toBe(200);
    expect((await request("PUT", "/report-schedule", UserRole.SUPER_ADMIN, "AUDITOR")).status).toBe(403);
    expect((await request("POST", "/report-schedule/run-now", UserRole.SUPER_ADMIN, "AUDITOR")).status).toBe(403);
    expect(mocks.saveSchedule).not.toHaveBeenCalled();
    expect(mocks.runSchedule).not.toHaveBeenCalled();

    expect((await request("PUT", "/report-schedule", UserRole.SUPER_ADMIN, "OWNER")).status).toBe(200);
    expect((await request("POST", "/report-schedule/run-now", UserRole.SUPER_ADMIN, "OWNER")).status).toBe(200);
    expect(mocks.saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ ...schedule, tenantId: null }));
    expect(mocks.runSchedule).toHaveBeenCalledWith({ userRole: UserRole.SUPER_ADMIN, tenantId: null });
  });
});
