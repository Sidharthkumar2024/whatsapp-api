import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import onboardingRouter from "./onboarding.routes";

const mocks = vi.hoisted(() => ({ status: vi.fn(), save: vi.fn(), audit: vi.fn() }));

vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/onboarding.service", () => ({
  getOnboardingStatus: mocks.status,
  saveOnboardingProfile: mocks.save,
}));
vi.mock("../services/audit.service", () => ({
  logAudit: mocks.audit,
  extractRequestMeta: () => ({}),
}));

const saved = { profile: { complete: true, name: "Updated business" } };
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      tenantId: req.get("x-test-tenant") ?? "tenant-a",
      userId: "workspace-member",
      userRole: req.get("x-test-role"),
    });
    next();
  });
  app.use("/onboarding", onboardingRouter);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Onboarding HTTP fixture did not start.");
  base = `http://127.0.0.1:${address.port}/onboarding`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.status.mockResolvedValue(saved);
  mocks.save.mockResolvedValue(saved);
});

function saveProfile(role: UserRole, tenant = "tenant-a") {
  return fetch(`${base}/profile`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-role": role, "x-test-tenant": tenant },
    body: JSON.stringify({ businessName: " Updated business ", tenantId: "unrelated-tenant" }),
  });
}

it.each([UserRole.AGENT, UserRole.TEAM_LEAD])("lets %s read onboarding without changing the profile", async (role) => {
  expect((await fetch(`${base}/status`, { headers: { "x-test-role": role } })).status).toBe(200);
  expect(mocks.status).toHaveBeenCalledWith("tenant-a");
  expect((await saveProfile(role)).status).toBe(403);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.audit).not.toHaveBeenCalled();
});

it.each(["tenant-a", "tenant-b"])("saves and audits the administrator's own profile for %s", async (tenant) => {
  const result = await saveProfile(UserRole.BUSINESS_ADMIN, tenant);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ success: true, data: saved });
  expect(mocks.save).toHaveBeenCalledWith(tenant, { businessName: "Updated business" });
  expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: tenant, resourceId: tenant, userId: "workspace-member" }));
});
