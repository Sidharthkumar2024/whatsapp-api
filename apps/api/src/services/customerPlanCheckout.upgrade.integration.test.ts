import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { beginCustomerPlanCheckout, handlePaidCustomerPlanSwiftUpiOrder } from "./customerPlanCheckout.service";
import type { MerchantResult } from "./partnerMerchantClient";

const merchant = vi.hoisted(() => ({ orders: new Map<string, MerchantResult>(), credentialId: "test-credential" }));
vi.mock("./platformSwiftUpiSettings.service", () => ({
  loadPlatformSwiftUpiCredentials: vi.fn(async () => ({
    credentialId: merchant.credentialId, value: { gateway: "SWIFTUPI", mode: "test" },
  })),
}));
vi.mock("./platformSettings.service", () => ({ getWebUrl: vi.fn(async () => "https://billing.example.test") }));
vi.mock("./customerPlanCheckoutTax.service", () => ({
  getCustomerPlanCheckoutTax: vi.fn(async () => ({ taxBps: 1800, source: "saved" })),
}));
vi.mock("./partnerMerchantClient", () => ({
  createMerchantIntent: vi.fn(async (_credentials, intent) => {
    const saved = {
      id: `test-${intent.id}`, reference: intent.id, amountInPaisa: intent.amountInPaisa, currency: intent.currency,
      paid: false, failed: false, live: false, paymentUrl: "https://app.swiftupi.com/pay/test-only",
    };
    merchant.orders.set(saved.id, saved);
    return saved;
  }),
  checkMerchantIntent: vi.fn(async (_credentials, id) => merchant.orders.get(id)),
  findSwiftUpiIntent: vi.fn(async (_credentials, reference) => merchant.orders.get(`test-${reference}`) ?? null),
}));

const prefix = `upgrade-${randomUUID()}`;
const quoteTime = new Date("2026-11-16T00:00:00.000Z");
const coveredStart = new Date("2026-11-01T00:00:00.000Z");
const coveredEnd = new Date("2026-12-01T00:00:00.000Z");
const gates = process.env.NEXAFLOW_COMMERCE_DB_TEST === "1";

describe.skipIf(!gates)("direct plan upgrade on isolated PostgreSQL", () => {
  const tenantIds: string[] = [];
  const planIds: string[] = [];
  let starterPlanId: string;
  let soloPlanId: string;
  let growthPlanId: string;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (url.hostname !== "127.0.0.1" || url.port !== "55432" || !url.pathname.startsWith("/nexaflow_commerce_")) {
      throw new Error("An isolated local commerce database is required.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (!override) continue;
      const target = new URL(override);
      if (target.hostname !== url.hostname || target.port !== url.port || target.pathname !== url.pathname) {
        throw new Error("Database overrides must point to the same isolated local commerce database.");
      }
    }
    const plan = { billingCycle: "monthly", messageQuota: 1_000, contactLimit: 1_000, agentLimit: 2, aiCreditsPerMonth: 5, campaignLimit: 5 };
    const starter = await prisma.plan.create({ data: { ...plan, name: "STARTER", displayName: `${prefix} Starter`, priceInPaisa: 0 } });
    planIds.push(starter.id);
    starterPlanId = starter.id;
    const solo = await prisma.plan.create({ data: { ...plan, name: "SOLO", displayName: `${prefix} Solo`, priceInPaisa: 1_000 } });
    planIds.push(solo.id);
    soloPlanId = solo.id;
    const growth = await prisma.plan.create({ data: { ...plan, name: "GROWTH", displayName: `${prefix} Growth`, priceInPaisa: 2_000, contactLimit: 2_000 } });
    planIds.push(growth.id);
    growthPlanId = growth.id;
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(quoteTime);
    merchant.orders.clear();
  });

  afterEach(() => vi.useRealTimers());

  afterAll(async () => {
    if (tenantIds.length) await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    if (planIds.length) await prisma.plan.deleteMany({ where: { id: { in: planIds } } });
    await prisma.$disconnect();
  });

  async function fundedWorkspace() {
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "DIRECT", contactLimit: 1_000 } });
    tenantIds.push(tenant.id);
    const user = await prisma.user.create({ data: { tenantId: tenant.id, name: "Upgrade test", email: `${tenant.id}@example.test`, password: "not-a-login-hash", role: "BUSINESS_ADMIN" } });
    const subscription = await prisma.subscription.create({ data: {
      tenantId: tenant.id, planId: soloPlanId, currentPeriodStart: coveredStart, currentPeriodEnd: coveredEnd,
    } });
    await prisma.customerPlanCheckout.create({ data: {
      tenantId: tenant.id, createdByUserId: user.id, planId: soloPlanId, planName: "Solo", idempotencyKey: randomUUID(),
      status: "PAID", gateway: "SWIFTUPI", gatewayLinkId: `previous-${tenant.id}`, subtotalInPaisa: 1_000,
      taxInPaisa: 180, amountInPaisa: 1_180, periodMonths: 1, expiresAt: coveredStart,
      paidAt: coveredStart, paidPeriodStart: coveredStart, paidPeriodEnd: coveredEnd, subscriptionId: subscription.id,
    } });
    return { tenant, user, subscription };
  }

  async function scenario() {
    const { tenant, user, subscription } = await fundedWorkspace();
    const checkout = await beginCustomerPlanCheckout({ tenantId: tenant.id, userId: user.id, planId: growthPlanId,
      expectedAmountInPaisa: 1_770, idempotencyKey: randomUUID(), gateway: "SWIFTUPI" });
    expect(checkout).toMatchObject({ status: "PENDING", creditInPaisa: 500, subtotalInPaisa: 1_500, taxInPaisa: 270 });
    const order = merchant.orders.get(`test-${checkout.id}`)!;
    merchant.orders.set(order.id, { ...order, paid: true, paymentUrl: null });
    return { tenant, user, subscription, checkout, order };
  }

  it("does not open a current-plan renewal while a matching downgrade is scheduled", async () => {
    const { tenant, user, subscription } = await fundedWorkspace();
    await prisma.customerPlanDowngrade.create({ data: {
      tenantId: tenant.id, subscriptionId: subscription.id, sourcePlanId: soloPlanId, targetPlanId: starterPlanId,
      effectiveAt: coveredEnd, createdByUserId: user.id,
    } });
    await expect(beginCustomerPlanCheckout({ tenantId: tenant.id, userId: user.id, planId: soloPlanId,
      expectedAmountInPaisa: 1_180, idempotencyKey: randomUUID(), gateway: "SWIFTUPI" })).rejects.toThrow("Cancel the scheduled downgrade");
    expect(merchant.orders.size).toBe(0);
    expect(await prisma.customerPlanDowngrade.findUnique({ where: { tenantId: tenant.id } })).not.toBeNull();
  });

  it("starts the fresh term only after capture and preserves a single invoice across duplicate confirmations", async () => {
    const { tenant, user, subscription, checkout, order } = await scenario();
    await prisma.customerPlanDowngrade.create({ data: {
      tenantId: tenant.id, subscriptionId: subscription.id, sourcePlanId: soloPlanId, targetPlanId: starterPlanId,
      effectiveAt: coveredEnd, createdByUserId: user.id,
    } });
    const paidAt = new Date("2026-11-16T00:11:00.000Z");
    vi.setSystemTime(paidAt);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: subscription.id } })).status).toBe("ACTIVE");
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(handlePaidCustomerPlanSwiftUpiOrder(checkout.id, order.id, merchant.credentialId)).resolves.toBe(true);
    }
    const end = new Date("2026-12-16T00:11:00.000Z");
    const active = await prisma.subscription.findMany({ where: { tenantId: tenant.id, status: "ACTIVE" } });
    expect(active).toEqual([expect.objectContaining({ planId: growthPlanId, currentPeriodStart: paidAt, currentPeriodEnd: end })]);
    expect(await prisma.subscription.findUnique({ where: { id: subscription.id } })).toMatchObject({ status: "CANCELLED", cancelledAt: paidAt });
    expect(await prisma.customerPlanCheckout.findUnique({ where: { id: checkout.id } })).toMatchObject({
      status: "PAID", paidAt, paidPeriodStart: paidAt, paidPeriodEnd: end, subscriptionId: active[0].id,
    });
    const invoices = await prisma.invoice.findMany({ where: { tenantId: tenant.id, planCheckoutId: checkout.id } });
    expect(invoices).toEqual([expect.objectContaining({ amountInPaisa: 1_770, subtotalInPaisa: 1_500,
      renderSnapshot: expect.objectContaining({ planUpgrade: { planPriceInPaisa: 2_000, creditInPaisa: 500 } }) })]);
    expect(await prisma.customerPlanDowngrade.findUnique({ where: { tenantId: tenant.id } })).toBeNull();
  });

  it.each(["source-changed", "late-capture"])("preserves current access and records a captured %s upgrade for review", async (variant) => {
    const { tenant, subscription, checkout, order } = await scenario();
    if (variant === "source-changed") {
      await prisma.subscription.update({ where: { id: subscription.id }, data: { currentPeriodEnd: new Date("2027-01-01T00:00:00.000Z") } });
    } else {
      vi.setSystemTime(new Date("2026-11-16T01:01:00.000Z"));
    }
    await expect(handlePaidCustomerPlanSwiftUpiOrder(checkout.id, order.id, merchant.credentialId)).resolves.toBe(true);
    expect(await prisma.subscription.findFirst({ where: { tenantId: tenant.id, status: "ACTIVE" } })).toMatchObject({ id: subscription.id, planId: soloPlanId });
    expect(await prisma.customerPlanCheckout.findUnique({ where: { id: checkout.id } })).toMatchObject({ status: "REVIEW", paidPeriodStart: null, paidPeriodEnd: null });
    expect(await prisma.invoice.count({ where: { tenantId: tenant.id, planCheckoutId: checkout.id } })).toBe(1);
  });
});
