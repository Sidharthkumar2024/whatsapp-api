import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { ZodError } from "zod";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { RequestWithAuth } from "../middleware/auth";

const m = vi.hoisted(() => ({ count: vi.fn(), list: vi.fn(), lookup: vi.fn(), scope: vi.fn(), create: vi.fn(), update: vi.fn(), userLookup: vi.fn(), userCreate: vi.fn(), transaction: vi.fn(), hash: vi.fn(), audit: vi.fn(), members: vi.fn(), invalidate: vi.fn() }));
vi.mock("../lib/redis", async original => ({ ...await original<typeof import("../lib/redis")>(), invalidateAuthContext: m.invalidate }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  tenant: { count: m.count, findMany: m.list, findUnique: m.lookup, findFirst: m.scope, create: m.create, update: m.update },
  user: { findFirst: m.userLookup, create: m.userCreate, findMany: m.members }, $transaction: m.transaction,
} }));
vi.mock("../middleware/auth", () => ({ requireAuth: ((req: RequestWithAuth, _res, next) => {
  if (!req.headers.authorization) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Authentication required."));
  req.userId = "fixture-operator"; req.tenantId = "fixture-platform";
  req.userRole = (req.get("x-fixture-role") ?? UserRole.SUPER_ADMIN) as UserRole;
  req.platformRole = req.get("x-fixture-platform-role") as RequestWithAuth["platformRole"];
  next();
}) satisfies RequestHandler }));
vi.mock("../services/auth.service", () => ({ authService: { hashPassword: m.hash } }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("./customer-whatsapp-connection.routes", async () => ({ platformCustomerWhatsAppConnectionRouter: (await import("express")).Router() }));
import router from "./tenants.routes";
import { createdTenantAdminSelect, tenantDetailSelect, tenantListSelect, tenantManagementSelect } from "../lib/tenantPublic";

const now = new Date("2026-12-04T01:00:00Z");
const tenant = (overrides: Record<string, unknown> = {}) => ({
  id: "fixture-customer", name: "Fixture business", type: "DIRECT", status: "ACTIVE", domain: "fixture.example.test",
  parentTenantId: null, partnerModel: null, partnerMarginEnabled: false,
  logoUrl: "https://fixture.example.test/logo.png", brandColors: '{"primary":"#0b8560"}', customCss: ".brand{color:green}",
  messageQuotaPerMonth: 1000000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 1000,
  createdAt: now, updatedAt: now,
  wabaAccessToken: "CANARY_ENCRYPTED_META_TOKEN", emailConfig: '{"password":"CANARY_SMTP_PASSWORD"}',
  futureCredential: "CANARY_FUTURE_TENANT_COLUMN",
  _count: { users: 2, contacts: 3, campaigns: 4, conversations: 5, internalValue: "CANARY_COUNT_EXTRA" },
  subscriptions: [{ id: "subscription", tenantId: "fixture-customer", planId: "plan", status: "ACTIVE", isTrial: false,
    trialEndsAt: null, currentPeriodStart: now, currentPeriodEnd: now, cancelledAt: null, createdAt: now, updatedAt: now,
    stripeSubscriptionId: "CANARY_STRIPE_ID", razorpaySubscriptionId: "CANARY_RAZORPAY_ID", futureProviderSecret: "CANARY_FUTURE_SUBSCRIPTION_COLUMN",
    plan: { id: "plan", name: "GROWTH", displayName: "Growth", description: "Fixture plan", priceInPaisa: 250000, billingCycle: "monthly",
      entitlements: { secret: "CANARY_NESTED_PLAN_POLICY" }, futureProviderSecret: "CANARY_FUTURE_PLAN_COLUMN" },
  }], ...overrides,
});
const admin = () => ({ id: "fixture-admin", tenantId: "fixture-customer", name: "Fixture admin", email: "fixture@example.test", role: "BUSINESS_ADMIN", status: "ACTIVE",
  emailVerified: now, createdAt: now, updatedAt: now, password: "CANARY_PASSWORD_HASH", twoFactorSecret: "CANARY_TOTP", emailOtpCodeHash: "CANARY_OTP_HASH",
  authSessionVersion: 71, futureCredential: "CANARY_FUTURE_USER_COLUMN" });
const createBody = { name: "New fixture", type: "WHITE_LABEL", domain: "new.example.test", adminEmail: "NEW@example.test", adminName: "New admin", adminPassword: "only-fixture-password" };
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api/v1/tenants", router);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ success: false });
  app.use(errors);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1/tenants`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.clearAllMocks(); m.members.mockResolvedValue([{ id: "member-a" }, { id: "member-b" }]); m.count.mockResolvedValue(1); m.list.mockResolvedValue([tenant()]);
  m.lookup.mockImplementation(async ({ where }: { where: { domain?: string } }) => where.domain ? null : tenant());
  m.scope.mockResolvedValue(null); m.userLookup.mockResolvedValue(null); m.hash.mockResolvedValue("CANARY_HASH_CREATED"); m.audit.mockResolvedValue(undefined);
  m.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...tenant(), ...data }));
  m.userCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...admin(), ...data }));
  m.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...tenant(), ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) }));
  const transaction = { tenant: { create: m.create }, user: { create: m.userCreate } };
  m.transaction.mockImplementation((work: unknown) => Array.isArray(work) ? Promise.all(work) : (work as (tx: typeof transaction) => unknown)(transaction));
});

function request(path = "", options: { method?: string; body?: unknown; role?: string; platformRole?: string; anonymous?: boolean } = {}) {
  return fetch(`${base}${path}`, { method: options.method ?? "GET", headers: {
    "Content-Type": "application/json", ...(!options.anonymous && { Authorization: "Bearer fixture-only" }),
    ...(options.role && { "x-fixture-role": options.role }), ...(options.platformRole && { "x-fixture-platform-role": options.platformRole }),
  }, ...(options.body !== undefined && { body: JSON.stringify(options.body) }) });
}
function noSecrets(value: unknown) {
  const json = JSON.stringify(value);
  expect(json).not.toContain("CANARY_");
  for (const key of ["wabaAccessToken", "emailConfig", "password", "twoFactorSecret", "emailOtpCodeHash", "authSessionVersion", "futureCredential", "futureProviderSecret", "stripeSubscriptionId", "razorpaySubscriptionId", "internalValue", "entitlements"]) expect(json).not.toContain(`"${key}":`);
}
function noWork() {
  for (const work of Object.values(m)) expect(work).not.toHaveBeenCalled();
}

it("allowlists a list even if a database adapter returns new credential fields", async () => {
  const response = await request(); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
  const result = await response.json(); noSecrets(result);
  expect(result.data).toEqual([{ id: "fixture-customer", name: "Fixture business", type: "DIRECT", status: "ACTIVE", domain: "fixture.example.test", parentTenantId: null,
    partnerModel: null, partnerMarginEnabled: false, createdAt: now.toISOString(), updatedAt: now.toISOString(), _count: { users: 2, contacts: 3, campaigns: 4 } }]);
  expect(result.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  expect(m.list).toHaveBeenCalledWith(expect.objectContaining({ select: tenantListSelect }));
});

it("preserves directory filters, pagination and explicit customerScope without raw row spreads", async () => {
  m.count.mockResolvedValue(17);
  const response = await request("?customerScope=direct&status=ACTIVE&type=DIRECT&search=Fixture&page=2&limit=1");
  const result = await response.json(); expect(response.status).toBe(200); noSecrets(result);
  expect(result.data[0].customerScope).toBe("direct"); expect(result.pagination).toMatchObject({ page: 2, limit: 1, total: 17, totalPages: 17 });
  expect(m.list).toHaveBeenCalledWith(expect.objectContaining({ skip: 1, take: 1, where: expect.objectContaining({ status: "ACTIVE", type: "DIRECT", AND: expect.any(Object), OR: [{ name: { contains: "Fixture", mode: "insensitive" } }, { domain: { contains: "Fixture", mode: "insensitive" } }] }) }));
});

it("keeps detail branding, limits, counts and safe subscription plan presentation", async () => {
  const response = await request("/fixture-customer"); const result = await response.json(); expect(response.status).toBe(200); noSecrets(result);
  expect(result.data).toMatchObject({ customerScope: "direct", logoUrl: "https://fixture.example.test/logo.png", brandColors: '{"primary":"#0b8560"}', customCss: ".brand{color:green}",
    messageQuotaPerMonth: 1000000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 1000, _count: { users: 2, contacts: 3, campaigns: 4, conversations: 5 } });
  expect(result.data.subscriptions[0].plan).toEqual({ id: "plan", name: "GROWTH", displayName: "Growth", description: "Fixture plan", priceInPaisa: 250000, billingCycle: "monthly" });
  expect(result.data.subscriptions[0]).toMatchObject({ id: "subscription", status: "ACTIVE", currentPeriodEnd: now.toISOString() });
  expect(m.lookup).toHaveBeenCalledExactlyOnceWith({ where: { id: "fixture-customer" }, select: tenantDetailSelect });
});

it("retains white-label customer classification after selecting only public detail fields", async () => {
  m.lookup.mockResolvedValue(tenant({ type: "BUSINESS" })); m.scope.mockResolvedValue({ id: "fixture-customer" });
  const response = await request("/fixture-customer"); const result = await response.json(); expect(response.status).toBe(200); noSecrets(result);
  expect(result.data.customerScope).toBe("white-label"); expect(m.scope).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "fixture-customer", type: "BUSINESS" }), select: { id: true } }));
});

it("creates the same tenant/admin shape with safe user fields while still hashing and auditing", async () => {
  const response = await request("", { method: "POST", body: createBody, platformRole: "OWNER" }); const result = await response.json(); expect(response.status).toBe(201); noSecrets(result);
  expect(Object.keys(result.data).sort()).toEqual(["admin", "tenant"]);
  expect(result.data.tenant).toMatchObject({ name: "New fixture", type: "WHITE_LABEL", partnerModel: "RESELLER", partnerMarginEnabled: false });
  expect(result.data.admin).toEqual({ id: "fixture-admin", tenantId: "fixture-customer", name: "New admin", email: "new@example.test", role: "WHITE_LABEL_ADMIN", status: "ACTIVE", emailVerified: expect.any(String), createdAt: now.toISOString(), updatedAt: now.toISOString() });
  expect(m.hash).toHaveBeenCalledExactlyOnceWith("only-fixture-password");
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ select: tenantManagementSelect }));
  expect(m.userCreate).toHaveBeenCalledWith(expect.objectContaining({ select: createdTenantAdminSelect, data: expect.objectContaining({ password: "CANARY_HASH_CREATED" }) }));
  expect(m.userLookup).toHaveBeenCalledWith({ where: { email: "new@example.test" }, select: { id: true } });
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ resource: "Tenant", action: "CREATE", resourceId: "fixture-customer" }));
});

it("returns only public updated fields and keeps update audits and input handling", async () => {
  const response = await request("/fixture-customer", { method: "PATCH", body: { name: "Changed fixture", status: "SUSPENDED" }, platformRole: "OPERATIONS" });
  const result = await response.json(); expect(response.status).toBe(200); noSecrets(result);
  expect(result.data).toMatchObject({ id: "fixture-customer", name: "Changed fixture", status: "SUSPENDED", brandColors: '{"primary":"#0b8560"}' });
  expect(result.data).not.toHaveProperty("subscriptions");
  expect(m.lookup).toHaveBeenCalledWith({ where: { id: "fixture-customer" }, select: { id: true, type: true, name: true, status: true } });
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "fixture-customer" }, select: tenantManagementSelect, data: expect.objectContaining({ name: "Changed fixture", status: "SUSPENDED", partnerActivationSuspendedAt: null }) }));
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "UPDATE", oldValues: { name: "Fixture business", status: "ACTIVE" }, newValues: { name: "Changed fixture", status: "SUSPENDED" } }));
});

it.each(["OWNER", "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("retains redacted list/detail reads for %s", async platformRole => {
  for (const path of ["", "/fixture-customer"]) { const response = await request(path, { platformRole }); expect(response.status).toBe(200); noSecrets(await response.json()); }
});

it("rejects anonymous requests before any database, password or audit work", async () => {
  for (const [path, method, body] of [["", "GET", undefined], ["/fixture-customer", "GET", undefined], ["", "POST", createBody], ["/fixture-customer", "PATCH", { name: "Changed" }]] as const) expect((await request(path, { method, body, anonymous: true })).status).toBe(401);
  noWork();
});

it.each(["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN", "TEAM_LEAD", "AGENT"])("rejects %s before any work on all four responses", async role => {
  for (const [path, method, body] of [["", "GET", undefined], ["/fixture-customer", "GET", undefined], ["", "POST", createBody], ["/fixture-customer", "PATCH", { name: "Changed" }]] as const) expect((await request(path, { method, body, role })).status).toBe(403);
  noWork();
});

it.each(["FINANCE", "SUPPORT", "AUDITOR"])("keeps %s tenant mutation denied before work", async platformRole => {
  for (const [path, method, body] of [["", "POST", createBody], ["/fixture-customer", "PATCH", { name: "Changed" }]] as const) expect((await request(path, { method, body, platformRole })).status).toBe(403);
  noWork();
});

it("keeps missing detail/update and invalid filters fail closed", async () => {
  m.lookup.mockResolvedValue(null);
  expect((await request("/missing")).status).toBe(404);
  expect((await request("/missing", { method: "PATCH", body: { name: "Changed" } })).status).toBe(404);
  expect((await request("?customerScope=partner")).status).toBe(400);
  expect(m.list).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
});

it("ends cached sign-ins as soon as a workspace is suspended or closed", async () => {
  expect((await request("/fixture-customer", { method: "PATCH", body: { status: "SUSPENDED" } })).status).toBe(200);
  expect(m.invalidate.mock.calls).toEqual([["member-a"], ["member-b"]]);
  m.invalidate.mockClear();
  expect((await request("/fixture-customer", { method: "PATCH", body: { name: "Renamed" } })).status).toBe(200);
  expect(m.invalidate).not.toHaveBeenCalled();
});
