import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { Prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import partners from "./partner.routes";

const mocks = vi.hoisted(() => ({
  partnerLookup: vi.fn(),
  accountLookup: vi.fn(),
  directUserUpdate: vi.fn(),
  clearTrusted: vi.fn(),
  disconnectVersion: vi.fn(),
  customerList: vi.fn(),
  domains: vi.fn(),
  transaction: vi.fn(),
  customerLookup: vi.fn(),
  tenantCreate: vi.fn(),
  tenantUpdate: vi.fn(),
  adminLookup: vi.fn(),
  adminCreate: vi.fn(),
  ownerCount: vi.fn(),
  memberUpdate: vi.fn(),
  memberDelete: vi.fn(),
  memberUpsert: vi.fn(),
  members: vi.fn(),
  invalidate: vi.fn(),
  invite: vi.fn(),
  paidSubscription: vi.fn(),
  suspension: vi.fn(),
  keyCreate: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    tenant: { findFirst: mocks.partnerLookup, findMany: mocks.customerList, count: vi.fn() },
    domain: { findMany: mocks.domains },
    apiKey: { create: mocks.keyCreate },
    $transaction: mocks.transaction,
    user: { findFirst: mocks.adminLookup, findUnique: mocks.accountLookup, update: mocks.directUserUpdate, upsert: mocks.memberUpsert },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/auth.service", () => ({ authService: { hashPassword: vi.fn(async () => "fixture-hash"), comparePassword: vi.fn(async () => true) } }));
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

vi.mock("../services/signInSecurity.service", () => ({ clearTrustedDevices: mocks.clearTrusted }));
vi.mock("../lib/realtime", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/realtime")>(), disconnectAccountSessionVersion: mocks.disconnectVersion,
}));
vi.mock("../services/email.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/email.service")>(), sendEmail: vi.fn(async () => {}),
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
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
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
  app.use((error: ApiError | ZodError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ZodError ? 400 : error.statusCode ?? 500).json({ message: error.message });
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
  mocks.domains.mockResolvedValue([]);
  mocks.customerLookup.mockResolvedValue(customer);
  mocks.tenantCreate.mockResolvedValue(customer);
  mocks.tenantUpdate.mockResolvedValue({ ...customer, status: "SUSPENDED" });
  mocks.adminLookup.mockResolvedValue(null);
  mocks.adminCreate.mockResolvedValue({ id: "admin-1", email: "admin@example.test" });
  mocks.ownerCount.mockResolvedValue(0);
  mocks.memberUpdate.mockResolvedValue({ id: "member-1", role: "WHITE_LABEL_ADMIN", partnerRole: "STAFF", status: "ACTIVE" });
  mocks.memberDelete.mockResolvedValue({ id: "member-1" });
  mocks.members.mockResolvedValue([{ id: "customer-admin" }, { id: "customer-agent" }]);
  mocks.paidSubscription.mockResolvedValue(null);
  mocks.customerList.mockResolvedValue([{ ...customer, users: [{ id: "admin-1" }] }]);
  mocks.transaction.mockImplementation((work) => Array.isArray(work) ? Promise.all(work) : work({
    $executeRaw: vi.fn(),
    tenant: { findFirst: mocks.customerLookup, create: mocks.tenantCreate, update: mocks.tenantUpdate },
    subscription: { findFirst: mocks.paidSubscription },
    auditLog: { findFirst: mocks.suspension },
    user: { findFirst: mocks.adminLookup, create: mocks.adminCreate, findMany: mocks.members,
      count: mocks.ownerCount, update: mocks.memberUpdate, delete: mocks.memberDelete },
  }));
});

function write(url: string, method: "POST" | "PATCH" | "DELETE", data: unknown, role = "OWNER") {
  return fetch(url, { method, headers: { "content-type": "application/json", "x-test-role": role }, body: JSON.stringify(data) });
}

describe("partner tier wallet checkout", () => {
  const payment = () => base.replace("/customers", "/program/pay-tier-fee");

  it.each(["ADMIN", "STAFF"])("blocks %s before assessing a wallet charge", async (role) => {
    expect((await write(payment(), "POST", {}, role)).status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([
    { tierId: "tier_paid_wl" },
    { tierId: "tier_paid_wl", amountPaise: 1999900, termMonths: 12, paidUntil: "tomorrow" },
  ])("rejects invalid or incomplete confirmation without falling back to the old contract", async (body) => {
    expect((await write(payment(), "POST", body)).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("passes ISO paid-through dates to the transaction and rejects changed terms", async () => {
    mocks.customerLookup.mockResolvedValue({
      id: "partner-1", partnerTier: { id: "cltierpaid0000000000000001", feePaise: 1999900, termMonths: 12, isActive: true },
      partnerTierPaidUntil: new Date("2027-12-01T00:00:00.000Z"),
    });
    const reply = await write(payment(), "POST", {
      tierId: "cltierpaid0000000000000001", amountPaise: 1999900, termMonths: 12, paidUntil: "2027-11-01T00:00:00.000Z",
    });
    expect(reply.status).toBe(409);
    expect(await reply.json()).toMatchObject({ message: expect.stringContaining("terms changed") });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });
});

describe("partner customer provisioning", () => {
  it("blocks customer access and provisioning for a new unpaid White-label owner", async () => {
    mocks.partnerLookup.mockResolvedValue({
      id: "partner-1", partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: null,
    });
    expect((await fetch(base)).status).toBe(403);
    const response = await write(base, "POST", payload);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ message: expect.stringContaining("first White-label term") });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.tenantCreate).not.toHaveBeenCalled();
  });

  it("allows customer access after the first White-label term is paid", async () => {
    mocks.partnerLookup.mockResolvedValue({
      id: "partner-1", partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: new Date("2027-11-21T00:00:00Z"),
    });
    expect((await fetch(base)).status).toBe(200);
  });

  it("requires finance capability before an account bundle purchase", async () => {
    const response = await write(base.replace("/customers", "/program/account-bundles"), "POST", {}, "STAFF");
    expect(response.status).toBe(403);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("requires funded activation before reopening an automatic unpaid pause", async () => {
    mocks.customerLookup.mockResolvedValueOnce({ ...customer, status: "SUSPENDED", partnerActivationSuspendedAt: new Date() }).mockResolvedValueOnce({ id: "partner-1" });
    const response = await write(`${base}/customer-1/status`, "PATCH", { status: "ACTIVE" });
    expect(response.status).toBe(409);
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it("lets an explicit manual suspension take ownership of an automatic unpaid pause", async () => {
    mocks.customerLookup.mockResolvedValueOnce({ ...customer, status: "SUSPENDED", partnerActivationSuspendedAt: new Date() });
    expect((await write(`${base}/customer-1/status`, "PATCH", { status: "SUSPENDED" })).status).toBe(200);
    expect(mocks.tenantUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "SUSPENDED", partnerActivationSuspendedAt: null } }));
    expect(mocks.invalidate).toHaveBeenCalledTimes(2);
  });

  it("keeps a platform suspension until the platform lifts it", async () => {
    mocks.customerLookup.mockResolvedValue({ ...customer, status: "SUSPENDED" });
    for (const resource of ["Tenant", "ComplianceEscalation"]) {
      mocks.suspension.mockResolvedValueOnce({ resource });
      expect((await write(`${base}/customer-1/status`, "PATCH", { status: "ACTIVE" })).status).toBe(403);
    }
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
    mocks.suspension.mockResolvedValueOnce({ resource: "PartnerCustomerStatus" });
    expect((await write(`${base}/customer-1/status`, "PATCH", { status: "ACTIVE" })).status).toBe(200);
  });

  it("leaves deleted customers out of the list", async () => {
    expect((await fetch(base)).status).toBe(200);
    expect(mocks.customerList).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { not: "DELETED" } }) }));
  });

  it("never revives a deleted customer", async () => {
    mocks.customerLookup.mockResolvedValue({ ...customer, status: "DELETED" });
    expect((await write(`${base}/customer-1/status`, "PATCH", { status: "ACTIVE" })).status).toBe(404);
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it("issues API keys in the format that requests accept", async () => {
    mocks.keyCreate.mockImplementation(async ({ data }) => ({ id: "key-1", createdAt: new Date(), user: null, ...data }));
    const response = await write(base.replace("/customers", "/api-keys"), "POST", { name: "Reporting" });
    expect(response.status).toBe(201);
    expect((await response.json()).data.key).toMatch(/^nxf_live_/);
  });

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

  it("shares the verified branded customer login in the invite and portfolio", async () => {
    mocks.domains.mockResolvedValueOnce([{ tenantId: "partner-1", domain: "panel.partner.example" }]);
    const created = await write(base, "POST", payload);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ data: { loginUrl: "https://panel.partner.example/login" } });
    expect(mocks.invite).toHaveBeenCalledWith(expect.objectContaining({ loginUrl: "https://panel.partner.example/login" }));

    mocks.domains.mockResolvedValueOnce([
      { tenantId: "customer-1", domain: "invalid.example@host.example" },
      { tenantId: "partner-1", domain: "panel.partner.example" },
      { tenantId: "customer-1", domain: "customer.partner.example" },
    ]);
    expect(await (await fetch(base)).json()).toMatchObject({ data: [{ loginUrl: "https://customer.partner.example/login" }] });
    expect(mocks.domains).toHaveBeenLastCalledWith(expect.objectContaining({ where: {
      status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", portalType: "CUSTOMER",
      OR: [{ tenantId: "partner-1" }, { tenantId: { in: ["customer-1"] }, partnerTenantId: "partner-1", tenant: { parentTenantId: "partner-1", type: "BUSINESS" } }],
    } }));
  });

  it("falls back to the canonical login when the partner domain is asleep", async () => {
    mocks.partnerLookup.mockResolvedValue({ id: "partner-1", domainAsleepSince: new Date() });
    expect(await (await fetch(base)).json()).toMatchObject({ data: [{ loginUrl: "https://app.example.test/login" }] });
    expect(mocks.domains).not.toHaveBeenCalled();
  });

  it("uses the canonical authentication host for split-origin deployments", async () => {
    const apiUrl = process.env.API_URL;
    vi.stubEnv("API_URL", "https://api.nexadly.com");
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    try {
      expect(await (await fetch(base)).json()).toMatchObject({ data: [{ loginUrl: "https://login.nexadly.com/login" }] });
    } finally {
      vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
      vi.stubEnv("API_URL", apiUrl);
    }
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

describe("partner team ownership", () => {
  const team = () => new URL("/partner/team/member-1", base).href;
  const actor = { id: "partner-admin" };
  const activeOwner = { id: "member-1", partnerRole: "OWNER", status: "ACTIVE" };
  const activeOwnerScope = {
    tenantId: "partner-1", role: "WHITE_LABEL_ADMIN", status: "ACTIVE",
    OR: [{ partnerRole: "OWNER" }, { partnerRole: null }],
  };

  it("blocks demotion of the last active legacy owner", async () => {
    mocks.adminLookup.mockResolvedValueOnce(actor).mockResolvedValueOnce({ ...activeOwner, partnerRole: null });
    const response = await write(`${team()}/role`, "PATCH", { partnerRole: "STAFF" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: expect.stringContaining("last owner") });
    expect(mocks.ownerCount).toHaveBeenCalledWith({ where: { ...activeOwnerScope, id: { not: "member-1" } } });
    expect(mocks.memberUpdate).not.toHaveBeenCalled();
  });

  it("changes a member's role inside a serializable transaction and invalidates their access", async () => {
    mocks.adminLookup.mockResolvedValueOnce(actor).mockResolvedValueOnce(activeOwner);
    mocks.ownerCount.mockResolvedValueOnce(1);
    expect((await write(`${team()}/role`, "PATCH", { partnerRole: "STAFF" })).status).toBe(200);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.adminLookup).toHaveBeenNthCalledWith(1, { where: { ...activeOwnerScope, id: "partner-admin" }, select: { id: true } });
    expect(mocks.memberUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "member-1", tenantId: "partner-1", role: "WHITE_LABEL_ADMIN", status: { not: "DELETED" } } }));
    expect(mocks.invalidate).toHaveBeenCalledWith("member-1");
  });

  it("denies a stale actor and protects other partner workspaces", async () => {
    expect((await write(team(), "DELETE", undefined)).status).toBe(403);
    expect(mocks.memberDelete).not.toHaveBeenCalled();
    mocks.adminLookup.mockResolvedValueOnce(actor);
    expect((await write(team(), "DELETE", undefined)).status).toBe(404);
    expect(mocks.adminLookup).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: "member-1", tenantId: "partner-1", role: "WHITE_LABEL_ADMIN", status: { not: "DELETED" } } }));
    expect(mocks.memberDelete).not.toHaveBeenCalled();
  });

  it("closes a removed member's account and keeps their history", async () => {
    mocks.adminLookup.mockResolvedValueOnce(actor).mockResolvedValueOnce({ ...activeOwner, partnerRole: "STAFF" });
    mocks.memberUpdate.mockResolvedValueOnce({ authSessionVersion: 4 });
    expect((await write(team(), "DELETE", undefined)).status).toBe(200);
    expect(mocks.memberUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "DELETED", authSessionVersion: { increment: 1 } } }));
    expect(mocks.disconnectVersion).toHaveBeenCalledWith("member-1", 3);
    expect(mocks.memberDelete).not.toHaveBeenCalled();
    expect(mocks.invalidate).toHaveBeenCalledWith("member-1");
  });

  it("adds a removed member back with fresh sessions", async () => {
    mocks.adminLookup.mockResolvedValueOnce(null);
    mocks.memberUpsert.mockResolvedValueOnce({ id: "member-1", email: "back@example.test", role: "WHITE_LABEL_ADMIN", partnerRole: "STAFF" });
    const response = await write(new URL("/partner/team", base).href, "POST", { email: "Back@example.test", name: "Back", password: "only-fixture-password" });
    expect(response.status).toBe(201);
    expect(mocks.memberUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ email_tenantId: { email: "back@example.test", tenantId: "partner-1" }, status: "DELETED" }),
      update: expect.objectContaining({ status: "ACTIVE", authSessionVersion: { increment: 1 } }),
    }));
  });

  it("returns a retryable conflict without invalidating sessions when concurrent removal is rolled back", async () => {
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("retry", { code: "P2034", clientVersion: "5.22.0" }));
    expect((await write(team(), "DELETE", undefined)).status).toBe(409);
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });
});


describe("password replacement invalidates old account sessions", () => {
  it("revokes the customer admin version after authorized recovery and keeps credentials out of the response", async () => {
    mocks.partnerLookup.mockImplementation(async ({ where }) => where.id === "customer-1" ? customer : { id: "partner-1", partnerModel: null, partnerMarginEnabled: false });
    mocks.adminLookup.mockResolvedValue({ id: "customer-admin", name: "Owner", email: "owner@example.test", status: "ACTIVE", authSessionVersion: 7 });
    mocks.directUserUpdate.mockImplementation(async ({ data }) => ({
      id: "customer-admin", name: "Owner", email: "owner@example.test", status: "ACTIVE",
      authSessionVersion: 7 + (data.authSessionVersion?.increment ?? 0),
    }));
    const response = await write(base + "/customer-1/admin-reset", "POST", {});
    expect(response.status).toBe(200);
    expect(mocks.directUserUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "customer-admin", tenantId: "customer-1" }),
      data: expect.objectContaining({ authSessionVersion: { increment: 1 } }),
    }));
    expect(mocks.disconnectVersion).toHaveBeenCalledWith("customer-admin", 7);
    expect(mocks.invalidate).toHaveBeenCalledWith("customer-admin");
    expect(mocks.clearTrusted).toHaveBeenCalledWith("customer-admin");
    expect((await response.json()).data.admin).not.toHaveProperty("authSessionVersion");
  });
  it("keeps STAFF from customer recovery", async () => {
    expect((await write(base + "/customer-1/admin-reset", "POST", {}, "STAFF")).status).toBe(403);
    expect(mocks.directUserUpdate).not.toHaveBeenCalled();
  });
  it("revokes only the replaced partner session version on a valid password change", async () => {
    mocks.accountLookup.mockResolvedValue({ id: "partner-admin", password: "old-hash", authSessionVersion: 4 });
    mocks.directUserUpdate.mockResolvedValue({ authSessionVersion: 5 });
    const response = await fetch(base.replace("/customers", "/account/password"), {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: "old-password", newPassword: "new-password" }),
    });
    expect(response.status).toBe(200);
    expect(mocks.directUserUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "partner-admin", tenantId: "partner-1", password: "old-hash" }),
      data: expect.objectContaining({ authSessionVersion: { increment: 1 } }),
    }));
    expect(mocks.disconnectVersion).toHaveBeenCalledExactlyOnceWith("partner-admin", 4);
    expect(mocks.invalidate).toHaveBeenCalledWith("partner-admin");
  });
});


describe("password-change authentication control", () => {
  it("refuses a wrong current password without changing or revoking anything", async () => {
    mocks.accountLookup.mockResolvedValue({ id: "partner-admin", password: "old-hash", authSessionVersion: 4 });
    const { authService } = await import("../services/auth.service");
    vi.mocked(authService.comparePassword).mockResolvedValueOnce(false);
    const response = await fetch(base.replace("/customers", "/account/password"), {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: "wrong-password", newPassword: "new-password" }),
    });
    expect(response.status).toBe(401);
    expect(mocks.directUserUpdate).not.toHaveBeenCalled();
    expect(mocks.disconnectVersion).not.toHaveBeenCalled();
    expect(mocks.clearTrusted).not.toHaveBeenCalled();
  });
});
