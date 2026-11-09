import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { Prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import partners from "./partner.routes";

const mocks = vi.hoisted(() => ({
  partnerLookup: vi.fn(),
  customerList: vi.fn(),
  transaction: vi.fn(),
  customerLookup: vi.fn(),
  tenantCreate: vi.fn(),
  tenantUpdate: vi.fn(),
  adminLookup: vi.fn(),
  adminCreate: vi.fn(),
  members: vi.fn(),
  invalidate: vi.fn(),
  invite: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    tenant: { findFirst: mocks.partnerLookup, findMany: mocks.customerList, count: vi.fn() },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/auth.service", () => ({ authService: { hashPassword: vi.fn(async () => "fixture-hash") } }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../lib/redis", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/redis")>(),
  invalidateAuthContext: mocks.invalidate,
}));
vi.mock("../services/platformSettings.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/platformSettings.service")>(),
  getWebUrl: async () => "https://app.example.test/",
}));
vi.mock("../services/customerProvisioning.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/customerProvisioning.service")>(),
  sendInviteEmail: mocks.invite,
}));

const customer = { id: "customer-1", name: "Salon", parentTenantId: "partner-1", status: "ACTIVE", subscriptions: [] };
const payload = {
  name: "Salon",
  adminEmail: "Admin@Example.Test",
  adminName: "Customer Admin",
  adminPassword: "Fixture-only-2026",
  seedStarterPack: false,
};
let server: Server;
let base: string;

beforeAll(async () => {
  vi.stubEnv("WEB_BASE_URL", "");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      userId: "partner-admin",
      tenantId: "partner-1",
      userRole: "WHITE_LABEL_ADMIN",
      partnerRole: req.get("x-test-role") ?? "OWNER",
    });
    next();
  });
  app.use("/partner", partners);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ message: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Partner HTTP test could not start.");
  base = `http://127.0.0.1:${address.port}/partner/customers`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.partnerLookup.mockResolvedValue({ id: "partner-1", partnerModel: null, partnerMarginEnabled: false });
  mocks.customerLookup.mockResolvedValue(customer);
  mocks.tenantCreate.mockResolvedValue(customer);
  mocks.tenantUpdate.mockResolvedValue({ ...customer, status: "SUSPENDED" });
  mocks.adminLookup.mockResolvedValue(null);
  mocks.adminCreate.mockResolvedValue({ id: "admin-1", email: "admin@example.test" });
  mocks.members.mockResolvedValue([{ id: "customer-admin" }, { id: "customer-agent" }]);
  mocks.customerList.mockResolvedValue([{ ...customer, users: [{ id: "admin-1" }] }]);
  mocks.transaction.mockImplementation((work) => Array.isArray(work) ? Promise.all(work) : work({
    tenant: { findFirst: mocks.customerLookup, create: mocks.tenantCreate, update: mocks.tenantUpdate },
    user: { findFirst: mocks.adminLookup, create: mocks.adminCreate, findMany: mocks.members },
  }));
});

function write(url: string, method: "POST" | "PATCH", data: unknown, role = "OWNER") {
  return fetch(url, { method, headers: { "content-type": "application/json", "x-test-role": role }, body: JSON.stringify(data) });
}

describe("partner customer provisioning", () => {
  it("checks the normalized login in the transaction and returns only selected admin fields", async () => {
    const response = await write(base, "POST", payload);
    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data).toMatchObject({ admin: { id: "admin-1" }, loginUrl: "https://app.example.test/login" });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.adminLookup).toHaveBeenCalledWith({ where: { email: "admin@example.test" }, select: { id: true } });
    const { select } = mocks.adminCreate.mock.calls[0][0];
    expect(select).not.toHaveProperty("password");
    expect(select).not.toHaveProperty("twoFactorSecret");
    expect(mocks.invite).toHaveBeenCalledWith(expect.objectContaining({ loginUrl: data.loginUrl, hasStarterPack: false }));
  });

  it("returns a retryable conflict for a concurrent write and sends no invite", async () => {
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("retry", { code: "P2034", clientVersion: "5.22.0" }));
    expect((await write(base, "POST", payload)).status).toBe(409);
    expect(mocks.invite).not.toHaveBeenCalled();
  });

  it("selects the partner portfolio fields without child credentials", async () => {
    expect((await fetch(base)).status).toBe(200);
    const { where, select } = mocks.customerList.mock.calls[0][0];
    expect(where).toMatchObject({ parentTenantId: "partner-1", type: "BUSINESS" });
    expect(select).not.toHaveProperty("wabaAccessToken");
    expect(select).not.toHaveProperty("emailConfig");
    expect(select.subscriptions.select).not.toHaveProperty("razorpaySubscriptionId");
  });

  it("invalidates customer member sessions after suspension and rejects partner staff provisioning", async () => {
    expect((await write(`${base}/customer-1/status`, "PATCH", { status: "SUSPENDED" })).status).toBe(200);
    expect(mocks.tenantUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: "customer-1", parentTenantId: "partner-1", type: "BUSINESS",
    } }));
    expect(mocks.invalidate.mock.calls).toEqual([["customer-admin"], ["customer-agent"]]);
    expect((await write(base, "POST", payload, "STAFF")).status).toBe(403);
  });
});
