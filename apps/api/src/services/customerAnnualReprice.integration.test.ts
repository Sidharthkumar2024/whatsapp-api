import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import express, { type Request, type Response, type NextFunction } from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";

const fixture = vi.hoisted(() => ({
  tenantId: "", userId: "", credentialId: "reprice-test-credential",
  orders: new Map<string, { id: string; reference: string; amountInPaisa: number; currency: string; paid: boolean; failed: boolean; live: boolean; paymentUrl: string | null }>(),
}));
vi.mock("./platformSwiftUpiSettings.service", () => ({ loadPlatformSwiftUpiCredentials: vi.fn(async () => ({
  credentialId: fixture.credentialId, value: { gateway: "SWIFTUPI", mode: "test" },
})) }));
vi.mock("./platformSettings.service", () => ({ getWebUrl: vi.fn(async () => "https://billing.example.test") }));
vi.mock("./customerPlanCheckoutTax.service", () => ({ getCustomerPlanCheckoutTax: vi.fn(async () => ({ taxBps: 1800, source: "test-fixture" })) }));
vi.mock("./partnerMerchantClient", () => ({
  createMerchantIntent: vi.fn(async (_credentials, input) => {
    const order = { id: `fixture-${input.id}`, reference: input.id, amountInPaisa: input.amountInPaisa, currency: input.currency,
      paid: false, failed: false, live: false, paymentUrl: "https://app.swiftupi.com/pay/test-only" };
    fixture.orders.set(order.id, order); return order;
  }),
  checkMerchantIntent: vi.fn(async (_credentials, id) => fixture.orders.get(id)),
  findSwiftUpiIntent: vi.fn(async (_credentials, reference) => fixture.orders.get(`fixture-${reference}`) ?? null),
}));
// Only local GET catalog contracts use synthetic auth; production middleware is unchanged.
vi.mock("../middleware/auth", () => ({
  requireAuth(req: Request, _res: Response, next: NextFunction) {
    Object.assign(req, { tenantId: fixture.tenantId, userId: fixture.userId, userRole: "BUSINESS_ADMIN" }); next();
  },
  requireTenantScope(_req: Request, _res: Response, next: NextFunction) { next(); },
}));
vi.mock("../middleware/rbac", () => ({ requirePermission: () => (_req: Request, _res: Response, next: NextFunction) => next() }));

import pricingRouter from "../routes/pricing.routes";
import billingRouter from "../routes/billing.routes";
import { inspectCustomerAnnualReprice, applyCustomerAnnualReprice } from "./customerAnnualReprice.service";
import { CUSTOMER_ANNUAL_CATALOG_REVISION, CUSTOMER_ANNUAL_PRICE_REVISION } from "./customerCatalogRevision";
import { beginCustomerPlanCheckout, handlePaidCustomerPlanSwiftUpiOrder } from "./customerPlanCheckout.service";

const suite = process.env.NEXAFLOW_REPRICE_DATABASE_TEST === "1" ? describe : describe.skip;
const now = new Date("2027-01-10T12:00:00Z");
const start = new Date("2026-12-01T12:00:00Z");
const end = new Date("2027-12-01T12:00:00Z");
const oldTotal = 471_882;

suite("annual catalog publication on a fresh isolated PostgreSQL database", () => {
  let server: Server;
  let origin: string;
  let ownerId: string;
  let paidTenantId: string;
  let paidUserId: string;
  let paidSubscriptionId: string;
  let pendingTenantId: string;
  let pendingUserId: string;
  let pendingCheckoutId: string;
  let pendingKey: string;
  let freeId: string;
  let oldSoloId: string;
  let oldRows: string;
  let financialBefore: string;
  let proposalHash: string;

  beforeAll(async () => {
    const database = new URL(process.env.DATABASE_URL!);
    if (database.hostname !== "127.0.0.1" || database.port !== "5446" || !database.pathname.startsWith("/nexaflow_commerce_annual_")) {
      throw new Error("Use a new isolated loopback nexaflow_commerce_annual_ database.");
    }
    for (const override of [process.env.DATABASE_URL_READ, process.env.DATABASE_URL_POOLED]) {
      if (override && new URL(override).href !== database.href) throw new Error("All database overrides must use the same isolated database.");
    }
    if (await prisma.plan.count()) throw new Error("This suite requires an empty disposable database.");
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(now);
    const common = { billingCycle: "annual", messageQuota: 1_000_000, aiCreditsPerMonth: 0,
      chatbotEnabled: true, connectedNumberLimit: 1, contactLimit: 1_000, agentLimit: 1, campaignLimit: 10 };
    const free = await prisma.plan.create({ data: { ...common, name: "STARTER", displayName: "Free Forever", priceInPaisa: 0, billingCycle: "monthly", contactLimit: 100 } });
    freeId = free.id;
    const solo = await prisma.plan.create({ data: { ...common, name: "SOLO", displayName: "Solo", priceInPaisa: 399_900 } });
    oldSoloId = solo.id;
    await prisma.plan.create({ data: { ...common, name: "GROWTH", displayName: "Growth", priceInPaisa: 599_900, connectedNumberLimit: 5, contactLimit: 5_000, agentLimit: 3, campaignLimit: 25 } });
    await prisma.plan.create({ data: { ...common, name: "PRO", displayName: "Pro", priceInPaisa: 749_900, connectedNumberLimit: 10, contactLimit: 20_000, agentLimit: 8, campaignLimit: 100 } });
    const owner = await prisma.user.create({ data: { email: `owner-${randomUUID()}@example.test`, name: "Fixture owner", role: "SUPER_ADMIN", platformRole: "OWNER", emailVerified: now, password: "not-a-login-hash" } });
    ownerId = owner.id;
    async function account(label: string, planId: string, periodEnd: Date) {
      const tenant = await prisma.tenant.create({ data: { name: label, type: "DIRECT", status: "ACTIVE" } });
      const user = await prisma.user.create({ data: { tenantId: tenant.id, name: label, role: "BUSINESS_ADMIN", email: `${randomUUID()}@example.test`, password: "not-a-login-hash", emailVerified: now } });
      const subscription = await prisma.subscription.create({ data: { tenantId: tenant.id, planId, currentPeriodStart: start, currentPeriodEnd: periodEnd } });
      return { tenant, user, subscription };
    }
    const paid = await account("Existing paid fixture", solo.id, end);
    paidTenantId = paid.tenant.id; paidUserId = paid.user.id; paidSubscriptionId = paid.subscription.id;
    const paidCheckout = await prisma.customerPlanCheckout.create({ data: {
      tenantId: paidTenantId, createdByUserId: paidUserId, planId: solo.id, planName: "Solo", idempotencyKey: randomUUID(),
      status: "PAID", gateway: "SWIFTUPI", gatewayCredentialId: fixture.credentialId, gatewayLinkId: "fixture-paid-before",
      subtotalInPaisa: 399_900, taxInPaisa: 71_982, amountInPaisa: oldTotal, currency: "INR", periodMonths: 12,
      expiresAt: now, paidAt: start, paidPeriodStart: start, paidPeriodEnd: end, subscriptionId: paid.subscription.id,
    } });
    await prisma.invoice.create({ data: { tenantId: paidTenantId, subscriptionId: paid.subscription.id,
      planCheckoutId: paidCheckout.id, invoiceNumber: `TEST-REPRICE-${randomUUID()}`, amountInPaisa: oldTotal,
      subtotalInPaisa: 399_900, taxInPaisa: 71_982, currency: "INR", status: "paid", dueAt: start, paidAt: start } });
    const pending = await account("Existing pending fixture", free.id, end);
    pendingTenantId = pending.tenant.id; pendingUserId = pending.user.id; pendingKey = randomUUID();
    const checkout = await prisma.customerPlanCheckout.create({ data: {
      tenantId: pendingTenantId, createdByUserId: pendingUserId, planId: solo.id, planName: "Solo", idempotencyKey: pendingKey,
      status: "PENDING", gateway: "SWIFTUPI", gatewayCredentialId: fixture.credentialId, gatewayLinkId: "fixture-pending-before",
      subtotalInPaisa: 399_900, taxInPaisa: 71_982, amountInPaisa: oldTotal, currency: "INR", periodMonths: 12,
      expiresAt: new Date(now.getTime() + 60 * 60_000), paymentUrl: "https://app.swiftupi.com/pay/test-only",
    } });
    pendingCheckoutId = checkout.id;
    fixture.orders.set("fixture-pending-before", { id: "fixture-pending-before", reference: checkout.id,
      amountInPaisa: oldTotal, currency: "INR", paid: false, failed: false, live: false, paymentUrl: checkout.paymentUrl });
    oldRows = JSON.stringify(await prisma.plan.findMany({ orderBy: { id: "asc" } }));
    financialBefore = await financialSnapshot();
    const app = express(); app.use(express.json()); app.use("/api/v1/pricing", pricingRouter); app.use("/api/v1/billing", billingRouter);
    server = await new Promise<Server>(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Loopback HTTP fixture failed.");
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await prisma.$disconnect(); vi.useRealTimers();
  });

  async function financialSnapshot() {
    return JSON.stringify({
      subscriptions: await prisma.subscription.findMany({ orderBy: { id: "asc" } }),
      checkouts: await prisma.customerPlanCheckout.findMany({ orderBy: { id: "asc" } }),
      invoices: await prisma.invoice.findMany({ orderBy: { id: "asc" } }),
    });
  }

  it("reads an exact proposal in a database-enforced read-only transaction without altering plans or money", async () => {
    const proposal = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return inspectCustomerAnnualReprice(tx);
    }, { isolationLevel: "RepeatableRead" });
    expect(proposal.status).toBe("ready"); proposalHash = proposal.proposalSha256;
    expect(proposal.changes.map(change => change.proposed.priceInPaisa)).toEqual([499_900, 699_900, 849_900]);
    expect(proposal.changes.find(change => change.source.id === oldSoloId)?.sourceReferences).toMatchObject({ subscriptions: 1, planCheckouts: 2 });
    expect(JSON.stringify(await prisma.plan.findMany({ orderBy: { id: "asc" } }))).toBe(oldRows);
    expect(await financialSnapshot()).toBe(financialBefore);
    expect(await prisma.auditLog.count({ where: { userAgent: "customer-annual-catalog-publisher" } })).toBe(0);
  });

  it("rolls back all revision and audit rows on an interrupted serializable publication", async () => {
    await expect(prisma.$transaction(async tx => {
      await applyCustomerAnnualReprice(tx, ownerId, proposalHash);
      throw new Error("fixture interrupt after publication writes");
    }, { isolationLevel: "Serializable" })).rejects.toThrow("fixture interrupt");
    expect(await prisma.plan.count()).toBe(4);
    expect(await prisma.auditLog.count({ where: { userAgent: "customer-annual-catalog-publisher" } })).toBe(0);
    expect(await financialSnapshot()).toBe(financialBefore);
  });

  it("publishes atomically, keeps current paid history, and serves one matching public/Billing catalog", async () => {
    const result = await prisma.$transaction(tx => applyCustomerAnnualReprice(tx, ownerId, proposalHash), { isolationLevel: "Serializable" });
    expect(result.status).toBe("published"); expect(result.createdPlanIds).toHaveLength(3);
    expect(await financialSnapshot()).toBe(financialBefore);
    expect(JSON.stringify(await prisma.plan.findMany({ where: { id: { notIn: result.createdPlanIds } }, orderBy: { id: "asc" } }))).toBe(oldRows);
    expect(await prisma.auditLog.count({ where: { userAgent: "customer-annual-catalog-publisher" } })).toBe(3);
    expect((await prisma.$transaction(tx => applyCustomerAnnualReprice(tx, ownerId, proposalHash), { isolationLevel: "Serializable" })).status).toBe("already_published");

    const response = await fetch(`${origin}/api/v1/pricing/plans`);
    expect(response.headers.get("x-nexaflow-catalog-selector")).toBe(CUSTOMER_ANNUAL_CATALOG_REVISION);
    const publicCatalog = (await response.json()).data;
    expect(publicCatalog.map((row: { priceInPaisa: number }) => row.priceInPaisa)).toEqual([0, 499_900, 699_900, 849_900]);
    fixture.tenantId = paidTenantId; fixture.userId = paidUserId;
    const billingResponse = await fetch(`${origin}/api/v1/billing`);
    expect(billingResponse.status).toBe(200);
    const billing = (await billingResponse.json()).data;
    expect(billing.plans.map((row: { id: string }) => row.id)).toEqual(publicCatalog.map((row: { id: string }) => row.id));
    expect(billing.currentSubscription.plan).toMatchObject({ id: oldSoloId, priceInPaisa: 399_900 });
    expect(await prisma.subscription.findUnique({ where: { id: paidSubscriptionId } })).toMatchObject({ planId: oldSoloId, currentPeriodEnd: end });
  });

  it("rejects a new old-price purchase while an existing pending snapshot can still settle at its approved amount", async () => {
    const buyer = await prisma.tenant.create({ data: { name: "New purchase fixture", type: "DIRECT", status: "ACTIVE" } });
    const user = await prisma.user.create({ data: { tenantId: buyer.id, email: `${randomUUID()}@example.test`, name: "New purchase", password: "not-a-login-hash", role: "BUSINESS_ADMIN" } });
    await prisma.subscription.create({ data: { tenantId: buyer.id, planId: freeId, currentPeriodStart: start, currentPeriodEnd: end } });
    await expect(beginCustomerPlanCheckout({ tenantId: buyer.id, userId: user.id, planId: oldSoloId,
      expectedAmountInPaisa: oldTotal, idempotencyKey: randomUUID(), gateway: "SWIFTUPI" })).rejects.toThrow("plan catalog changed");
    expect(await prisma.customerPlanCheckout.count({ where: { tenantId: buyer.id } })).toBe(0);

    const existing = fixture.orders.get("fixture-pending-before")!;
    fixture.orders.set(existing.id, { ...existing, paid: true, paymentUrl: null });
    expect(await handlePaidCustomerPlanSwiftUpiOrder(pendingCheckoutId, existing.id, fixture.credentialId)).toBe(true);
    expect(await prisma.customerPlanCheckout.findUnique({ where: { id: pendingCheckoutId } })).toMatchObject({ status: "PAID", planId: oldSoloId, amountInPaisa: oldTotal });
    expect(await prisma.invoice.findUnique({ where: { planCheckoutId: pendingCheckoutId } })).toMatchObject({ subtotalInPaisa: 399_900, taxInPaisa: 71_982, amountInPaisa: oldTotal });
    await expect(beginCustomerPlanCheckout({ tenantId: pendingTenantId, userId: pendingUserId, planId: oldSoloId,
      expectedAmountInPaisa: oldTotal, idempotencyKey: pendingKey, gateway: "SWIFTUPI" })).resolves.toMatchObject({ status: "PAID", amountInPaisa: oldTotal });

    const current = await beginCustomerPlanCheckout({ tenantId: buyer.id, userId: user.id,
      planId: CUSTOMER_ANNUAL_PRICE_REVISION.SOLO.id, expectedAmountInPaisa: 589_882,
      idempotencyKey: randomUUID(), gateway: "SWIFTUPI" });
    expect(current).toMatchObject({ status: "PENDING", subtotalInPaisa: 499_900, taxInPaisa: 89_982, amountInPaisa: 589_882 });
    expect(await prisma.invoice.count({ where: { tenantId: paidTenantId } })).toBe(1);
  });
});
