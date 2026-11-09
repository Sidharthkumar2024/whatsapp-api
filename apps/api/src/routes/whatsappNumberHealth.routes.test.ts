import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import router from "./whatsapp.routes";

const mocks = vi.hoisted(() => ({ checkNumberHealth: vi.fn(), removeNumber: vi.fn(), logAudit: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({ ...await importOriginal<typeof import("@nexaflow/db")>(), prisma: {} }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/wabaNumber.service", () => ({
  checkNumberHealth: mocks.checkNumberHealth,
  removeNumber: mocks.removeNumber,
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: mocks.logAudit }));

let server: Server;
let numberUrl: string;

beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => {
    const userRole = req.get("x-test-role");
    if (userRole) Object.assign(req, { tenantId: "tenant-a", userId: "user-a", userRole });
    next();
  });
  app.use("/api/v1/whatsapp", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("WhatsApp HTTP fixture did not start.");
  numberUrl = `http://127.0.0.1:${address.port}/api/v1/whatsapp/numbers/number-a`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => vi.resetAllMocks());

const owner = { "x-test-role": UserRole.BUSINESS_ADMIN };

describe("WhatsApp number health", () => {
  it("requires an authenticated user with WABA_CONFIGURE", async () => {
    expect((await fetch(`${numberUrl}/health`)).status).toBe(401);
    expect((await fetch(`${numberUrl}/health`, { headers: { "x-test-role": UserRole.AGENT } })).status).toBe(403);
    expect(mocks.checkNumberHealth).not.toHaveBeenCalled();
  });

  it("uses the authenticated tenant and number path ID and prevents caching", async () => {
    const data = { status: "unavailable", reason: "meta_unavailable" };
    mocks.checkNumberHealth.mockResolvedValue(data);
    const response = await fetch(`${numberUrl}/health?tenantId=tenant-b`, { headers: owner });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data });
    expect(mocks.checkNumberHealth).toHaveBeenCalledWith("tenant-a", "number-a");
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it("passes missing and foreign number results through as 404", async () => {
    mocks.checkNumberHealth.mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found."));
    expect((await fetch(`${numberUrl}/health`, { headers: owner })).status).toBe(404);
  });

  it("returns the shared API success shape after removing a number", async () => {
    const response = await fetch(numberUrl, { method: "DELETE", headers: owner });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: null });
    expect(mocks.removeNumber).toHaveBeenCalledWith("tenant-a", "number-a");
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "DELETE", resourceId: "number-a" }));
  });
});
