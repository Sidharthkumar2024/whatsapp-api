import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { activateCustomerAccount, planChangeForTierPartner } from "./partnerProgram.service";

vi.mock("../lib/redis", () => ({ invalidateAuthContext: vi.fn() }));

const gated = process.env.NEXAFLOW_COMMERCE_DB_TEST === "1";
describe.skipIf(!gated)("partner price of a larger plan on isolated PostgreSQL", () => {
  const prefix = `plan-price-${randomUUID()}`;
  const plans: Record<string, string> = {};
  let tierId: string, partnerId: string;
  const customers: string[] = [];
  const balance = async () => (await prisma.wallet.findUniqueOrThrow({ where: { tenantId_type: { tenantId: partnerId, type: "PARTNER_CREDIT" } } })).balanceCredits;

  async function customer(planId: string) {
    const now = new Date();
    const row = await prisma.tenant.create({ data: { name: `${prefix}-${customers.length}`, type: "BUSINESS", parentTenantId: partnerId } });
    customers.push(row.id);
    await prisma.subscription.create({ data: { tenantId: row.id, planId, isTrial: true, trialEndsAt: new Date(now.getTime() + 86_400_000), currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + 86_400_000) } });
    return row.id;
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (url.hostname !== "127.0.0.1" || !url.pathname.startsWith("/nexaflow_commerce_")) throw new Error("An isolated local commerce database is required.");
    tierId = (await prisma.partnerTier.create({ data: { code: prefix, name: "Tier", whiteLabel: true, freeAccounts: 1, includedFullAccounts: 1, basicPricePaise: 150_000, fullPricePaise: 250_000 } })).id;
    for (const [name, partnerYearlyPricePaise] of [["GROWTH", null], ["PRO", 600_000]] as const) {
      plans[name] = (await prisma.plan.create({ data: { name, displayName: prefix, priceInPaisa: 1, billingCycle: "annual", partnerLevel: "FULL", partnerYearlyPricePaise, messageQuota: 1, contactLimit: 1, agentLimit: 1, aiCreditsPerMonth: 0, campaignLimit: 1 } })).id;
    }
    partnerId = (await prisma.tenant.create({ data: { name: prefix, type: "WHITE_LABEL", partnerTierId: tierId, partnerTierSince: new Date() } })).id;
    await prisma.wallet.create({ data: { tenantId: partnerId, type: "PARTNER_CREDIT", balanceCredits: 2_000_000 } });
  });
  afterAll(async () => {
    await prisma.partnerAccountCharge.deleteMany({ where: { partnerTenantId: partnerId } });
    await prisma.tenant.deleteMany({ where: { id: { in: [...customers, partnerId] } } });
    await prisma.plan.deleteMany({ where: { id: { in: Object.values(plans) } } });
    await prisma.partnerTier.delete({ where: { id: tierId } });
    await prisma.$disconnect();
  });

  it("debits the plan's own price and leaves the included account for a standard plan", async () => {
    const large = await activateCustomerAccount(partnerId, await customer(plans.PRO));
    expect(large.charge).toMatchObject({ free: false, chargedPaise: 600_000 });
    expect(await balance()).toBe(1_400_000);
    const standard = await activateCustomerAccount(partnerId, await customer(plans.GROWTH));
    expect(standard.charge).toMatchObject({ free: true, chargedPaise: 0 });
    expect(await balance()).toBe(1_400_000);
  });

  it("debits the difference once when a paid customer moves to the larger plan", async () => {
    const id = await customer(plans.GROWTH);
    await activateCustomerAccount(partnerId, id);
    const before = await balance();
    const current = await prisma.subscription.findFirstOrThrow({ where: { tenantId: id }, orderBy: { createdAt: "desc" }, include: { plan: true } });
    const newPlan = await prisma.plan.findUniqueOrThrow({ where: { id: plans.PRO } });
    const change = (canCharge: boolean) => prisma.$transaction(tx => planChangeForTierPartner(tx, { partnerTenantId: partnerId, customerTenantId: id, current, newPlan, canCharge }));
    await expect(change(false)).rejects.toMatchObject({ statusCode: 403 });
    expect(await balance()).toBe(before);
    await change(true);
    expect(before - await balance()).toBe(350_000);
  });
});
