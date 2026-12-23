import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import routes from "./admin.routes";

const m = vi.hoisted(() => ({
  plan: { findMany: vi.fn(), findUnique: vi.fn() },
  tenant: { findUnique: vi.fn(), update: vi.fn() },
  subscription: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  auditLog: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  transaction: vi.fn(), lock: vi.fn(), email: vi.fn(), audit: vi.fn(), summary: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: { plan: m.plan, tenant: m.tenant, subscription: m.subscription, auditLog: m.auditLog, $transaction: m.transaction }, prismaRead: {} }));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../lib/queue", () => ({}));
vi.mock("../lib/redis", () => ({}));
vi.mock("../lib/observability", () => ({}));
vi.mock("../services/ai.service", () => ({}));
vi.mock("../services/features.service", () => ({ ALL_FEATURES: [], FEATURE_LABELS: {} }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/walletReconciliation.service", () => ({}));
vi.mock("../services/adminBillingOverview.service", () => ({ summarizeAdminBillingSubscriptions: m.summary }));
vi.mock("../services/serverSecurity.service", () => ({}));
vi.mock("../services/subscriptionLifecycle.service", () => ({ queueSubscriptionLifecycleEmail: m.email }));
vi.mock("../services/customerPlanCheckout.service", () => ({ lockTenantPlans: m.lock }));

const tenantId = "c0000000000000000000000001", planId = "c0000000000000000000000002", requestId = "c0000000000000000000000003";
const now = new Date();
const tenant = { id: tenantId, name: "Fixture customer", type: "DIRECT", status: "ACTIVE", parentTenantId: null };
const plan = { id: planId, name: "GROWTH", displayName: "Growth", billingCycle: "monthly", priceInPaisa: 123400, contactLimit: 100, agentLimit: 2, campaignLimit: 5, aiCreditsPerMonth: 0 };
const request = { id: requestId, tenantId, action: "BILLING_PLAN_REQUEST", resource: "Subscription", resourceId: tenantId, tenant, user: { id: "fixture-owner", name: "Owner", email: "owner@example.test" }, oldValues: null as string | null, newValues: JSON.stringify({ requestedPlanId: planId, requestedDisplayName: "Growth" }), createdAt: now };
const subscription = { id: "fixture-subscription", tenantId, planId, isTrial: false, status: "ACTIVE", currentPeriodStart: new Date(now.getTime() - 1000), currentPeriodEnd: new Date(now.getTime() + 86400000), updatedAt: new Date(now.getTime() - 1000), plan, tenant };
const tx = { plan: m.plan, tenant: m.tenant, subscription: m.subscription, auditLog: m.auditLog };
let server: Server, base: string, active: typeof subscription | null;
let activation: { resourceId: string; newValues: string } | null;

beforeAll(async () => {
  const app = express(); app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { userId: "fixture-operator", userRole: req.get("x-role") ?? UserRole.SUPER_ADMIN, platformRole: req.get("x-platform-role") ?? "OWNER" }); next();
  });
  app.use("/api/v1/admin", routes);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ApiError ? error.statusCode : 500).json({ success: false }));
  server = await new Promise(resolve => { const handle = app.listen(0, "127.0.0.1", () => resolve(handle)); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture did not start"); base = `http://127.0.0.1:${address.port}/api/v1/admin`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks(); active = null; activation = null; let tail = Promise.resolve<unknown>(undefined);
  m.transaction.mockImplementation((arg: unknown) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    const next = tail.then(() => (arg as (db: typeof tx) => unknown)(tx)); tail = next.catch(() => undefined); return next;
  });
  m.plan.findUnique.mockResolvedValue(plan); m.plan.findMany.mockResolvedValue([plan]);
  m.tenant.findUnique.mockResolvedValue(tenant); m.tenant.update.mockResolvedValue(tenant);
  m.auditLog.findMany.mockImplementation(async (args: { where?: { resource?: string } }) => args.where?.resource === "BillingPlanRequestActivation" ? activation ? [activation] : [] : [request]);
  m.auditLog.findFirst.mockImplementation(async (args: { where?: { id?: string; resource?: string } }) => args.where?.resource === "BillingPlanRequestActivation" ? activation : args.where?.id ? request : { id: requestId });
  m.auditLog.create.mockImplementation(async (args: { data: { resourceId: string; newValues: string } }) => { activation = args.data; return activation; });
  m.subscription.findMany.mockImplementation(async () => active ? [active] : []);
  m.subscription.findFirst.mockImplementation(async () => active);
  m.subscription.updateMany.mockResolvedValue({ count: 0 });
  m.subscription.create.mockImplementation(async () => { active = subscription; return active; });
  m.summary.mockReturnValue({ activeSubscriptions: 0, activeMrrInPaisa: 0, directMrrInPaisa: 0, partnerMrrInPaisa: 0, partnerAgencyProfitInPaisa: 0, partnerSummaries: [] });
});
const activate = (body: Record<string, unknown> = {}, headers: Record<string, string> = {}) => fetch(`${base}/subscriptions`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ tenantId, planId, status: "ACTIVE", planRequestId: requestId, ...body }) });

it("reports the live plan and a completed request after activation instead of the old audit snapshot", async () => {
  active = subscription;
  const response = await fetch(`${base}/billing`);
  expect(response.status).toBe(200);
  const row = (await response.json()).data.planRequests[0];
  expect(row).toMatchObject({ activationStatus: "ACTIVE", currentPlan: { displayName: "Growth" } });
});

it("serializes duplicate request activation without replacing a subscription or notifying twice", async () => {
  const responses = await Promise.all([activate(), activate()]);
  expect(responses.map(response => response.status).sort()).toEqual([200, 201]);
  expect(m.subscription.create).toHaveBeenCalledTimes(1);
  expect(m.subscription.updateMany).toHaveBeenCalledTimes(1);
  expect(m.email).toHaveBeenCalledTimes(1);
  expect(m.auditLog.create).toHaveBeenCalledTimes(1);
  expect(m.lock).toHaveBeenCalledWith(tx, tenantId);
});

it.each([
  { label: "another customer", row: { ...request, tenantId: "c0000000000000000000000009" } },
  { label: "another requested plan", row: { ...request, newValues: JSON.stringify({ requestedPlanId: "c0000000000000000000000009" }) } },
  { label: "a changed provider", row: { ...request, newValues: JSON.stringify({ requestedPlanId: planId, catalogSource: "PARTNER", partnerTenantId: "c0000000000000000000000009" }) } },
])("rejects activation bound to $label", async ({ row }) => {
  m.auditLog.findFirst.mockResolvedValue(row);
  expect((await activate()).status).toBe(409);
  expect(m.subscription.create).not.toHaveBeenCalled(); expect(m.subscription.updateMany).not.toHaveBeenCalled(); expect(m.email).not.toHaveBeenCalled();
});

it("rejects a superseded plan request without reverting the customer's newer choice", async () => {
  m.auditLog.findFirst.mockImplementation(async (args: { where?: { id?: string } }) => args.where?.id ? request : { id: "c0000000000000000000000009" });
  expect((await activate()).status).toBe(409);
  expect(m.subscription.create).not.toHaveBeenCalled();
});

it("never replays a consumed request after a later plan change or expiry", async () => {
  expect((await activate()).status).toBe(201);
  active = null;
  expect((await activate()).status).toBe(409);
  expect(m.subscription.create).toHaveBeenCalledTimes(1); expect(m.email).toHaveBeenCalledTimes(1);
  const response = await fetch(`${base}/billing`);
  expect((await response.json()).data.planRequests[0].activationStatus).toBe("SUPERSEDED");
});

it("rejects an unprocessed request after another subscription replaced its starting plan", async () => {
  active = { ...subscription, id: "newer-subscription", planId: "c0000000000000000000000009" };
  expect((await activate()).status).toBe(409);
  expect(m.subscription.create).not.toHaveBeenCalled(); expect(m.email).not.toHaveBeenCalled();
  const response = await fetch(`${base}/billing`);
  expect((await response.json()).data.planRequests[0].activationStatus).toBe("SUPERSEDED");
});

it("activates a fresh request tied to its unchanged starting subscription, including an expired period", async () => {
  active = { ...subscription, id: "starting-subscription", planId: "c0000000000000000000000009", currentPeriodEnd: new Date(now.getTime() - 1000) };
  const currentRequest = { ...request, resourceId: active.id, oldValues: JSON.stringify({ planId: active.planId }) };
  m.auditLog.findFirst.mockImplementation(async (args: { where?: { id?: string; resource?: string } }) => args.where?.resource === "BillingPlanRequestActivation" ? activation : args.where?.id ? currentRequest : { id: requestId });
  expect((await activate()).status).toBe(201);
  expect(m.subscription.create).toHaveBeenCalledTimes(1); expect(m.email).toHaveBeenCalledTimes(1);
});

it.each(["plan change", "term extension", "plan change and reversal"])("rejects an old request after a same-ID Owner %s", async (change) => {
  const sourcePlanId = "c0000000000000000000000008", newerPlanId = "c0000000000000000000000009";
  active = { ...subscription, planId: sourcePlanId };
  const currentRequest = { ...request, resourceId: active.id, oldValues: JSON.stringify({ planId: sourcePlanId }) };
  m.auditLog.findFirst.mockImplementation(async (args: { where?: { id?: string; resource?: string } }) => args.where?.resource === "BillingPlanRequestActivation" ? activation : args.where?.id ? currentRequest : { id: requestId });
  m.auditLog.findMany.mockImplementation(async (args: { where?: { resource?: string } }) => args.where?.resource === "BillingPlanRequestActivation" ? [] : [currentRequest]);
  m.plan.findUnique.mockImplementation(async (args: { where: { id: string } }) => ({ ...plan, id: args.where.id }));
  m.subscription.findUnique.mockImplementation(async () => active);
  m.subscription.findUniqueOrThrow.mockImplementation(async () => active);
  m.subscription.updateMany.mockImplementation(async (args: { where: { id?: string }; data: object }) => {
    if (args.where.id && active?.id === args.where.id) { active = { ...active, ...args.data, updatedAt: new Date(now.getTime() + 1000) }; return { count: 1 }; }
    return { count: 0 };
  });
  const patch = (body: object) => fetch(`${base}/subscriptions/${subscription.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  expect((await patch(change === "term extension" ? { currentPeriodEnd: new Date(now.getTime() + 172800000) } : { planId: newerPlanId })).status).toBe(200);
  if (change === "plan change and reversal") expect((await patch({ planId: sourcePlanId })).status).toBe(200);
  const writes = m.subscription.updateMany.mock.calls.length, emails = m.email.mock.calls.length;
  expect((await activate()).status).toBe(409);
  expect(m.subscription.create).not.toHaveBeenCalled(); expect(m.subscription.updateMany).toHaveBeenCalledTimes(writes); expect(m.email).toHaveBeenCalledTimes(emails);
  const response = await fetch(`${base}/billing`);
  expect((await response.json()).data.planRequests[0].activationStatus).toBe("SUPERSEDED");
});

it("disables older and malformed requests while retaining the latest valid request", async () => {
  m.auditLog.findMany.mockImplementation(async (args: { where?: { resource?: string } }) => args.where?.resource === "BillingPlanRequestActivation" ? [] : [request, { ...request, id: "c0000000000000000000000008" }, { ...request, tenantId: null, tenant: null, newValues: "invalid JSON" }]);
  const response = await fetch(`${base}/billing`);
  expect((await response.json()).data.planRequests.map((row: { activationStatus: string }) => row.activationStatus)).toEqual(["REQUESTED", "SUPERSEDED", "UNAVAILABLE"]);
});

it("keeps manual assignment compatible and Owner-only", async () => {
  expect((await activate({}, { "x-platform-role": "FINANCE" })).status).toBe(403);
  expect((await activate({}, { "x-role": "BUSINESS_ADMIN" })).status).toBe(403);
  expect(m.subscription.create).not.toHaveBeenCalled();
  expect((await activate({ planRequestId: undefined })).status).toBe(201);
  expect(m.auditLog.findFirst).not.toHaveBeenCalled();
});
