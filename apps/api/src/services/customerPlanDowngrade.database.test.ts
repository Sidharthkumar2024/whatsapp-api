import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, type PlanName } from "@nexaflow/db";
import {
  applyDueFreePlanDowngrade, cancelCustomerPlanDowngrade,
  getCustomerPlanDowngrade, scheduleCustomerPlanDowngrade,
} from "./customerPlanDowngrade.service";
import { lockTenantPlans } from "./customerPlanLock.service";
import { availableCustomerPlanCheckouts } from "./customerPlanCheckout.service";

const suite = process.env.PARTNER_COMMERCE_DATABASE_TEST === "1" ? describe : describe.skip;
const now = new Date("2030-01-10T00:00:00Z");
const effectiveAt = new Date("2030-02-10T00:00:00Z");
const start = new Date("2029-02-10T00:00:00Z");
const tenants: string[] = [];
const plans: string[] = [];

suite("scheduled direct plan downgrades in isolated PostgreSQL", () => {
  beforeAll(() => {
    const database = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(database.hostname) || !database.pathname.startsWith("/nexaflow_commerce_")) {
      throw new Error("Use an isolated local nexaflow_commerce_ database.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (override && new URL(override).href !== database.href) throw new Error("Use the same isolated database for overrides.");
    }
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    await prisma.plan.deleteMany({ where: { id: { in: plans } } });
    await prisma.$disconnect();
  });

  async function plan(name: PlanName, billingCycle: string, priceInPaisa: number, limit: number) {
    const record = await prisma.plan.create({
      data: {
        name, displayName: `Test ${name}`, billingCycle, priceInPaisa, contactLimit: limit, agentLimit: limit,
        aiCreditsPerMonth: limit, campaignLimit: limit, messageQuota: limit,
      },
    });
    plans.push(record.id);
    return record;
  }

  async function fixture(status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
    const workspace = await prisma.tenant.create({ data: {
      name: randomUUID(), type: "DIRECT", status, contactLimit: 80, agentLimit: 10,
      aiCreditsPerMonth: 10, campaignLimit: 10, messageQuotaPerMonth: 10,
    } });
    tenants.push(workspace.id);
    const owner = await prisma.user.create({ data: {
      tenantId: workspace.id, email: `${randomUUID()}@example.test`, name: "Fixture owner",
      password: "not-a-real-password", role: "BUSINESS_ADMIN", status: "ACTIVE",
    } });
    const [pro, growth, soloMonthly, free] = await Promise.all([
      plan("PRO", "annual", 100_000, 10), plan("GROWTH", "yearly", 80_000, 8),
      plan("SOLO", "monthly", 10_000, 3), plan("STARTER", "monthly", 0, 1),
    ]);
    const subscription = await prisma.subscription.create({ data: {
      tenantId: workspace.id, planId: pro.id, currentPeriodStart: start, currentPeriodEnd: effectiveAt,
    } });
    return { workspace, actor: { userId: owner.id }, pro, growth, soloMonthly, free, subscription };
  }

  it("schedules only lower valid tiers and keeps the paid term and checkout history intact", async () => {
    const f = await fixture();
    const before = await getCustomerPlanDowngrade(f.workspace.id, now);
    expect(before.eligiblePlanIds).toEqual(expect.arrayContaining([f.growth.id, f.free.id]));
    expect(before.eligiblePlanIds).not.toContain(f.soloMonthly.id);
    await expect(scheduleCustomerPlanDowngrade(f.workspace.id, f.soloMonthly.id, f.actor, now)).rejects.toMatchObject({ statusCode: 409 });
    const expected = { targetPlanId: f.growth.id, planName: f.growth.displayName, effectiveAt };
    await expect(scheduleCustomerPlanDowngrade(f.workspace.id, f.growth.id, f.actor, now)).resolves.toMatchObject({ scheduled: expected });
    await expect(scheduleCustomerPlanDowngrade(f.workspace.id, f.growth.id, f.actor, now)).resolves.toMatchObject({ scheduled: expected });
    const active = { ...f.subscription, plan: f.pro };
    expect(availableCustomerPlanCheckouts(f.workspace, [f.growth], active, 1800, now, ["SWIFTUPI"])).toEqual([]);
    expect(availableCustomerPlanCheckouts(f.workspace, [f.growth], active, 1800, effectiveAt, ["SWIFTUPI"])).toEqual([
      { planId: f.growth.id, subtotalInPaisa: 80_000, taxInPaisa: 14_400, amountInPaisa: 94_400, currency: "INR", periodMonths: 12 },
    ]);
    expect(await prisma.subscription.findUnique({ where: { id: f.subscription.id } })).toMatchObject({
      status: "ACTIVE", currentPeriodEnd: effectiveAt, planId: f.pro.id,
    });
    await prisma.subscription.update({ where: { id: f.subscription.id }, data: { status: "EXPIRED" } });
    await expect(getCustomerPlanDowngrade(f.workspace.id, effectiveAt)).resolves.toEqual({ scheduled: expected, eligiblePlanIds: [] });
    expect(await prisma.customerPlanCheckout.count({ where: { tenantId: f.workspace.id } })).toBe(0);
    expect(await prisma.invoice.count({ where: { tenantId: f.workspace.id } })).toBe(0);
    expect(await prisma.walletTransaction.count({ where: { tenantId: f.workspace.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { tenantId: f.workspace.id, resource: "CustomerPlanDowngrade" } })).toBe(1);
  });

  it("blocks an open checkout and removes stale schedules idempotently", async () => {
    const f = await fixture();
    const checkout = await prisma.customerPlanCheckout.create({
      data: {
        tenantId: f.workspace.id, planId: f.pro.id, planName: f.pro.displayName, createdByUserId: f.actor.userId,
        idempotencyKey: randomUUID(), amountInPaisa: 100, subtotalInPaisa: 100, taxInPaisa: 0, periodMonths: 12, expiresAt: effectiveAt,
      },
    });
    await expect(scheduleCustomerPlanDowngrade(f.workspace.id, f.free.id, f.actor, now)).rejects.toMatchObject({ statusCode: 409 });
    await prisma.customerPlanCheckout.update({ where: { id: checkout.id }, data: { status: "EXPIRED" } });
    await scheduleCustomerPlanDowngrade(f.workspace.id, f.free.id, f.actor, now);
    await prisma.subscription.update({ where: { id: f.subscription.id }, data: { currentPeriodEnd: new Date("2031-02-10T00:00:00Z") } });
    await expect(getCustomerPlanDowngrade(f.workspace.id, now)).resolves.toMatchObject({ scheduled: null });
    await expect(cancelCustomerPlanDowngrade(f.workspace.id, f.actor, now)).resolves.toMatchObject({ scheduled: null });
    await expect(cancelCustomerPlanDowngrade(f.workspace.id, f.actor, now)).resolves.toMatchObject({ scheduled: null });
    expect(await prisma.auditLog.count({ where: { tenantId: f.workspace.id, action: "DELETE", resource: "CustomerPlanDowngrade" } })).toBe(1);
  });

  it("applies Free once at expiry and retains customized limits", async () => {
    const f = await fixture();
    await scheduleCustomerPlanDowngrade(f.workspace.id, f.free.id, f.actor, now);
    async function expire() {
      return prisma.$transaction(async tx => {
        await lockTenantPlans(tx, f.workspace.id);
        await tx.subscription.update({ where: { id: f.subscription.id }, data: { status: "EXPIRED" } });
        return applyDueFreePlanDowngrade(tx, f.subscription, effectiveAt);
      });
    }
    expect(await expire()).toBe(true);
    expect(await expire()).toBe(false);
    expect(await prisma.subscription.findMany({ where: { tenantId: f.workspace.id }, orderBy: { currentPeriodStart: "asc" } })).toMatchObject([
      { id: f.subscription.id, planId: f.pro.id, status: "EXPIRED", currentPeriodEnd: effectiveAt },
      { planId: f.free.id, status: "ACTIVE", currentPeriodStart: effectiveAt },
    ]);
    expect(await prisma.tenant.findUnique({ where: { id: f.workspace.id } })).toMatchObject({
      contactLimit: 80, agentLimit: 1, aiCreditsPerMonth: 1, campaignLimit: 1, messageQuotaPerMonth: 1,
    });
    expect(await prisma.customerPlanCheckout.count({ where: { tenantId: f.workspace.id } })).toBe(0);
    expect(await prisma.invoice.count({ where: { tenantId: f.workspace.id } })).toBe(0);
    expect(await prisma.walletTransaction.count({ where: { tenantId: f.workspace.id } })).toBe(0);
    await expect(getCustomerPlanDowngrade(f.workspace.id, effectiveAt)).resolves.toEqual({ scheduled: null, eligiblePlanIds: [] });
  });

  it("denies access for suspended workspaces", async () => {
    const f = await fixture("SUSPENDED");
    await expect(getCustomerPlanDowngrade(f.workspace.id, now)).rejects.toMatchObject({ statusCode: 403 });
    await expect(scheduleCustomerPlanDowngrade(f.workspace.id, f.free.id, f.actor, now)).rejects.toMatchObject({ statusCode: 403 });
    await expect(cancelCustomerPlanDowngrade(f.workspace.id, f.actor, now)).rejects.toMatchObject({ statusCode: 403 });
  });
});
