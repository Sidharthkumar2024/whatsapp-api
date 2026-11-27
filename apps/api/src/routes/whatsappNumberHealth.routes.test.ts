import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// auth.service reads JWT secrets at import time; do not depend on another test file setting them.
vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-only-jwt-secret";
  process.env.JWT_REFRESH_SECRET ??= "test-only-jwt-refresh-secret";
});
import router from "./whatsapp.routes";

const mocks = vi.hoisted(() => ({ checkNumberHealth: vi.fn(), removeNumber: vi.fn(), completeEmbeddedSignup: vi.fn(), logAudit: vi.fn(), createDataset: vi.fn(), deregister: vi.fn() }));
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
vi.mock("../services/metaSignup.service", () => ({ completeEmbeddedSignup: mocks.completeEmbeddedSignup }));
vi.mock("../services/numberManagement.service", async (load) => ({
  ...await load<typeof import("../services/numberManagement.service")>(),
  createNumberConversionsDataset: mocks.createDataset,
  deregisterNumberAtMeta: mocks.deregister,
}));

let server: Server;
let whatsappUrl: string;
const numberUrl = () => `${whatsappUrl}/numbers/number-a`;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const userRole = req.get("x-test-role");
    if (userRole) Object.assign(req, { tenantId: "tenant-a", userId: "user-a", userRole });
    if (req.get("x-test-impersonation")) Object.assign(req, { impersonating: true });
    next();
  });
  app.use("/api/v1/whatsapp", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ code: error.code });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("WhatsApp HTTP fixture did not start.");
  whatsappUrl = `http://127.0.0.1:${address.port}/api/v1/whatsapp`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => vi.resetAllMocks());

const owner = { "x-test-role": UserRole.BUSINESS_ADMIN };

it("blocks Meta deregistration during support impersonation", async () => {
  const response = await fetch(`${numberUrl()}/deregister`, {
    method: "POST",
    headers: { ...owner, "content-type": "application/json", "x-test-impersonation": "true" },
    body: JSON.stringify({ phoneNumberId: "123456" }),
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ code: ErrorCodes.IMPERSONATION_BLOCKED });
  expect(mocks.deregister).not.toHaveBeenCalled();
  expect(mocks.logAudit).not.toHaveBeenCalled();
});

describe("WhatsApp number health", () => {
  it("requires an authenticated user with WABA_CONFIGURE", async () => {
    expect((await fetch(`${numberUrl()}/health`)).status).toBe(401);
    expect((await fetch(`${numberUrl()}/health`, { headers: { "x-test-role": UserRole.AGENT } })).status).toBe(403);
    expect(mocks.checkNumberHealth).not.toHaveBeenCalled();
  });

  it("uses the authenticated tenant and number path ID and prevents caching", async () => {
    const data = { status: "unavailable", reason: "meta_unavailable" };
    mocks.checkNumberHealth.mockResolvedValue(data);
    const response = await fetch(`${numberUrl()}/health?tenantId=tenant-b`, { headers: owner });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data });
    expect(mocks.checkNumberHealth).toHaveBeenCalledWith("tenant-a", "number-a");
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it("passes missing and foreign number results through as 404", async () => {
    mocks.checkNumberHealth.mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found."));
    expect((await fetch(`${numberUrl()}/health`, { headers: owner })).status).toBe(404);
  });

  it("returns the shared API success shape after removing a number", async () => {
    const response = await fetch(numberUrl(), { method: "DELETE", headers: owner });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: null });
    expect(mocks.removeNumber).toHaveBeenCalledWith("tenant-a", "number-a");
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "DELETE", resourceId: "number-a" }));
  });
});

describe("WhatsApp primary reconnect", () => {
  const input = { code: "test_code", wabaId: "123456", phoneNumberId: "654321" };

  function complete(path = "/embedded-signup/reconnect", role = UserRole.BUSINESS_ADMIN) {
    return fetch(`${whatsappUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-role": role },
      body: JSON.stringify({ ...input, tenantId: "foreign-tenant", mode: "connect" }),
    });
  }

  it("requires WABA_CONFIGURE before forwarding the reconnect request", async () => {
    expect((await complete(undefined, UserRole.AGENT)).status).toBe(403);
    expect(mocks.completeEmbeddedSignup).not.toHaveBeenCalled();
  });

  it("uses reconnect mode from the route and scopes the token refresh to the authenticated tenant", async () => {
    const data = { ...input, code: undefined, metaBusinessId: "987654", accessTokenPreview: "token…0000", webhookSubscribed: false };
    mocks.completeEmbeddedSignup.mockResolvedValue(data);
    const response = await complete();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data });
    expect(mocks.completeEmbeddedSignup).toHaveBeenCalledWith({ tenantId: "tenant-a", input, mode: "reconnect" });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-a", userId: "user-a", resourceId: "tenant-a",
      newValues: { source: "embedded-signup-reconnect", wabaId: input.wabaId, phoneNumberId: input.phoneNumberId, metaBusinessId: "987654", accessTokenPreview: "token…0000", webhookSubscribed: false },
    }));

    expect((await complete("/embedded-signup")).status).toBe(200);
    expect(mocks.completeEmbeddedSignup).toHaveBeenLastCalledWith({ tenantId: "tenant-a", input, mode: "connect" });
  });

  it("returns a stale connection conflict before recording a successful audit event", async () => {
    mocks.completeEmbeddedSignup.mockRejectedValue(new ApiError(ErrorCodes.CONFLICT, 409, "Connection changed."));
    expect((await complete()).status).toBe(409);
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });
});

describe("WhatsApp Conversions API dataset creation", () => {
  function request(body: unknown, role: UserRole = UserRole.BUSINESS_ADMIN) {
    return fetch(`${numberUrl()}/conversions-dataset`, {
      method: "POST", headers: { "content-type": "application/json", "x-test-role": role }, body: JSON.stringify(body),
    });
  }

  it("requires WABA_CONFIGURE before creating a dataset", async () => {
    expect((await request({ name: "Bookings" }, UserRole.AGENT)).status).toBe(403);
    expect(mocks.createDataset).not.toHaveBeenCalled();
  });

  it("uses the authenticated tenant and number path and audits a created dataset", async () => {
    mocks.createDataset.mockResolvedValue({ wabaId: "987", status: "available", datasetIds: ["654"], created: true });
    const response = await request({ name: " Bookings " });
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data: { status: "available", datasetIds: ["654"], created: true } });
    expect(mocks.createDataset).toHaveBeenCalledWith("tenant-a", "number-a", "Bookings");
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-a", action: "CREATE", resource: "WhatsAppConversionsDataset", resourceId: "654",
      newValues: { wabaId: "987", wabaNumberId: "number-a" },
    }));
  });

  it("returns an existing dataset without auditing a create", async () => {
    mocks.createDataset.mockResolvedValue({ wabaId: "987", status: "available", datasetIds: ["654"], created: false });
    const response = await request({ name: "Bookings" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { status: "available", datasetIds: ["654"], created: false } });
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });
});

// Existing transport/config fixtures model an enabled rollout.
vi.mock("../services/channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true) }));
