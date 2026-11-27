import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { activateCustomerAccount, purchasePartnerAccountBundle, recordPartnerActivationDeadline, renewCustomerAccount, reviewYearlyCustomerAccount } from "./partnerProgram.service";
import { suspendUnpaidPartnerCustomers } from "./partnerAccountLifecycle.service";
import { prepareWhiteLabelSetup } from "./whitelabel.service";

vi.mock("../lib/redis", () => ({ invalidateAuthContext: vi.fn() }));

// Explicit opt-in: CI's ordinary unit run never mutates a database. Run against
// an isolated, migrated local PostgreSQL DB, never an existing demo/production DB.
const enabled = process.env.PARTNER_COMMERCE_DATABASE_TEST === "1";
const suite = enabled ? describe : describe.skip;
const prefix = `commerce_test_${randomUUID()}`;
const now = new Date();
const day = 86_400_000;
let actor = "";
const tiers: string[] = [];
const parents: string[] = [];
const plans: string[] = [];

suite("partner account commerce with real PostgreSQL transactions", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.startsWith("/nexaflow_commerce_")) {
      throw new Error("Use a dedicated local nexaflow_commerce_ database for these tests.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (!override) continue;
      const target = new URL(override);
      if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.port !== url.port || target.pathname !== url.pathname) {
        throw new Error("Database overrides must target the same isolated local commerce database.");
      }
    }
    const admin = await prisma.user.create({ data: { email: `${prefix}@example.test`, name: prefix, password: "not-a-login-password", role: "SUPER_ADMIN", status: "ACTIVE" } });
    actor = admin.id;
  });

  afterAll(async () => {
    if (!actor) { await prisma.$disconnect(); return; }
    // Delete only this suite's fixtures; other teams may share the isolated DB.
    await prisma.partnerAccountCharge.deleteMany({ where: { partnerTenantId: { in: parents } } });
    await prisma.partnerAccountBundlePurchase.deleteMany({ where: { partnerTenantId: { in: parents } } });
    await prisma.tenant.deleteMany({ where: { id: { in: parents } } });
    await prisma.partnerAccountBundle.deleteMany({ where: { tierId: { in: tiers } } });
    await prisma.partnerTier.deleteMany({ where: { id: { in: tiers } } });
    await prisma.plan.deleteMany({ where: { id: { in: plans } } });
    await prisma.auditLog.deleteMany({ where: { userId: actor } });
    await prisma.user.deleteMany({ where: { id: actor } });
    await prisma.$disconnect();
  });

  async function fixture(options: { quantity?: number; balance?: number; included?: number; policy?: boolean } = {}) {
    const tier = await prisma.partnerTier.create({ data: {
      code: `${prefix}_${tiers.length}`, name: "Test configured tier", accountBundlesEnabled: true,
      basicPricePaise: 1700, fullPricePaise: 2600, includedFullAccounts: options.included ?? 0,
      unpaidActivationEnabled: options.policy ?? true, activationGraceDays: 7, maxTrials: 100,
    } });
    tiers.push(tier.id);
    const partner = await prisma.tenant.create({ data: { name: prefix, type: "WHITE_LABEL", partnerTierId: tier.id, partnerTierSince: now } });
    parents.push(partner.id);
    const plan = await prisma.plan.create({ data: { name: "CUSTOM", displayName: prefix, priceInPaisa: 5000, billingCycle: "annual", partnerLevel: "FULL", messageQuota: 10, contactLimit: 10, agentLimit: 1, aiCreditsPerMonth: 0, campaignLimit: 1 } });
    plans.push(plan.id);
    const offer = await prisma.partnerAccountBundle.create({ data: { tierId: tier.id, name: "Configured test capacity", level: "FULL", quantity: options.quantity ?? 1, pricePaise: 900, isActive: true } });
    const wallet = await prisma.wallet.create({ data: { tenantId: partner.id, type: "PARTNER_CREDIT", balanceCredits: options.balance ?? 10000 } });
    const input = { bundleId: offer.id, idempotencyKey: randomUUID(), expectedPricePaise: offer.pricePaise, expectedQuantity: offer.quantity };
    const customer = async (settings: { due?: Date | null; paid?: boolean; status?: "ACTIVE" | "SUSPENDED"; auto?: Date | null } = {}) => {
      const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", parentTenantId: partner.id, status: settings.status ?? "ACTIVE", partnerActivationDueAt: settings.due, partnerActivationSuspendedAt: settings.auto } });
      await prisma.subscription.create({ data: { tenantId: tenant.id, planId: plan.id, isTrial: !settings.paid,
        currentPeriodStart: new Date(now.getTime() - day), currentPeriodEnd: new Date(now.getTime() + 7 * day),
        trialEndsAt: settings.paid ? null : new Date(now.getTime() + 7 * day) } });
      return tenant;
    };
    return { tier, partner, plan, offer, wallet, input, customer };
  }

  it("deduplicates concurrent purchases and preserves the immutable paid entitlement", async () => {
    const f = await fixture({ quantity: 2 });
    const results = await Promise.all([purchasePartnerAccountBundle(f.partner.id, f.input, actor, now), purchasePartnerAccountBundle(f.partner.id, f.input, actor, now)]);
    expect(new Set(results.map(r => r.purchase.id)).size).toBe(1);
    expect(results.filter(r => r.replayed)).toHaveLength(1);
    expect(await prisma.partnerAccountBundlePurchase.count({ where: { partnerTenantId: f.partner.id } })).toBe(1);
    expect(await prisma.walletTransaction.count({ where: { tenantId: f.partner.id, referenceType: "partner_account_bundle" } })).toBe(1);
    expect(await prisma.walletCurrencyLedger.count({ where: { tenantId: f.partner.id, amountCredits: 900 } })).toBe(1);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(9100);
    await prisma.partnerAccountBundle.update({ where: { id: f.offer.id }, data: { isActive: false, pricePaise: 1900 } });
    expect((await purchasePartnerAccountBundle(f.partner.id, f.input, actor, now)).replayed).toBe(true);
    const customer = await f.customer();
    const activated = await activateCustomerAccount(f.partner.id, customer.id, actor, now, { allowWalletCharge: false });
    expect(activated.charge).toMatchObject({ chargedPaise: 0, bundlePurchaseId: results[0].purchase.id, free: false });
    expect((await prisma.partnerAccountBundlePurchase.findUniqueOrThrow({ where: { id: results[0].purchase.id } })).usedQuantity).toBe(1);
  });

  it("rolls back stale terms, missing funds and wrong-tier offers without creating capacity", async () => {
    const f = await fixture({ balance: 100 });
    await expect(purchasePartnerAccountBundle(f.partner.id, { ...f.input, expectedPricePaise: 901 }, actor, now)).rejects.toMatchObject({ statusCode: 409 });
    await expect(purchasePartnerAccountBundle(f.partner.id, f.input, actor, now)).rejects.toBeDefined();
    const other = await fixture();
    await expect(purchasePartnerAccountBundle(other.partner.id, f.input, actor, now)).rejects.toMatchObject({ statusCode: 404 });
    expect(await prisma.partnerAccountBundlePurchase.count({ where: { partnerTenantId: f.partner.id } })).toBe(0);
    expect(await prisma.walletTransaction.count({ where: { tenantId: f.partner.id } })).toBe(0);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(100);
  });

  it("rolls back the domain and branding when the wallet cannot pay for white-label setup", async () => {
    const { tier, partner, wallet } = await fixture({ balance: 4900 });
    await prisma.partnerTier.update({ where: { id: tier.id }, data: { whiteLabel: true, feePaise: 5000 } });
    const hostname = `paid-${randomUUID()}.example.test`;
    const payment = { quote: { tierId: tier.id, amountPaise: 5000, termMonths: tier.termMonths }, userId: actor };

    await expect(prepareWhiteLabelSetup(partner.id, hostname, { brandName: "Paid Partner" }, now, payment))
      .rejects.toMatchObject({ statusCode: 402 });

    expect(await prisma.domain.findUnique({ where: { domain: hostname } })).toBeNull();
    expect(await prisma.branding.findUnique({ where: { tenantId: partner.id } })).toBeNull();
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: partner.id } })).partnerTierPaidUntil).toBeNull();
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: wallet.id } })).balanceCredits).toBe(4900);
    expect(await prisma.walletTransaction.count({ where: { tenantId: partner.id } })).toBe(0);
    expect(await prisma.walletCurrencyLedger.count({ where: { tenantId: partner.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { resourceId: partner.id, resource: "PartnerTierFee" } })).toBe(0);
  });

  it("charges and reserves a hostname once across concurrent white-label setup submissions", async () => {
    const { tier, partner, wallet } = await fixture();
    await prisma.partnerTier.update({ where: { id: tier.id }, data: { whiteLabel: true, feePaise: 5000 } });
    const hostname = `paid-${randomUUID()}.example.test`;
    const payment = { quote: { tierId: tier.id, amountPaise: 5000, termMonths: tier.termMonths }, userId: actor };
    const submit = () => prepareWhiteLabelSetup(partner.id, hostname, { brandName: "Paid Partner" }, now, payment);

    const results = await Promise.all([submit(), submit()]);
    const created = results.find(result => result.created);
    const replayed = results.find(result => !result.created);

    expect(created).toMatchObject({ payment: { replayed: false, chargedPaise: 5000, walletTransactionId: expect.any(String) } });
    expect(created?.payment?.paidUntil.getTime()).toBeGreaterThan(now.getTime());
    expect(replayed).toMatchObject({
      domain: { id: created?.domain.id },
      payment: { ...created?.payment, replayed: true },
    });
    expect(await prisma.domain.count({ where: { tenantId: partner.id, domain: hostname } })).toBe(1);
    expect(await prisma.branding.findUniqueOrThrow({ where: { tenantId: partner.id } })).toMatchObject({ brandName: "Paid Partner" });
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: partner.id } })).partnerTierPaidUntil).toEqual(created?.payment?.paidUntil);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: wallet.id } })).balanceCredits).toBe(5000);
    expect(await prisma.walletTransaction.count({ where: { tenantId: partner.id, referenceType: "partner_tier_fee" } })).toBe(1);
    expect(await prisma.walletCurrencyLedger.count({ where: { tenantId: partner.id, amountCredits: 5000 } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { resourceId: partner.id, resource: "PartnerTierFee" } })).toBe(1);
  });

  it("rejects reuse of a purchase key for different terms and keeps disabled tiers closed", async () => {
    const f = await fixture();
    await purchasePartnerAccountBundle(f.partner.id, f.input, actor, now);
    await expect(purchasePartnerAccountBundle(f.partner.id, { ...f.input, expectedQuantity: 2 }, actor, now)).rejects.toMatchObject({ statusCode: 409 });
    await prisma.partnerTier.update({ where: { id: f.tier.id }, data: { accountBundlesEnabled: false } });
    await expect(purchasePartnerAccountBundle(f.partner.id, { ...f.input, idempotencyKey: randomUUID() }, actor, now)).rejects.toMatchObject({ statusCode: 403 });
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(9100);
  });

  it("uses the oldest prepaid account for renewal without a second wallet debit", async () => {
    const f = await fixture();
    const first = await purchasePartnerAccountBundle(f.partner.id, f.input, actor, now);
    await purchasePartnerAccountBundle(f.partner.id, { ...f.input, idempotencyKey: randomUUID() }, actor, now);
    const customer = await f.customer({ paid: true });
    const result = await renewCustomerAccount(f.partner.id, customer.id, actor, now, { allowWalletCharge: false });
    expect(result.charge).toMatchObject({ bundlePurchaseId: first.purchase.id, chargedPaise: 0, kind: "RENEWAL" });
    expect(result.subscription.currentPeriodEnd.getTime()).toBeGreaterThan(now.getTime() + 365 * day);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(8200);
  });

  it("cannot consume the same prepaid account twice across concurrent customer activations", async () => {
    const f = await fixture();
    const purchase = await purchasePartnerAccountBundle(f.partner.id, f.input, actor, now);
    const [one, two] = await Promise.all([f.customer(), f.customer()]);
    const results = await Promise.allSettled([one, two].map(c => activateCustomerAccount(f.partner.id, c.id, actor, now, { allowWalletCharge: false })));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    expect((await prisma.partnerAccountBundlePurchase.findUniqueOrThrow({ where: { id: purchase.purchase.id } })).usedQuantity).toBe(1);
    expect(await prisma.partnerAccountCharge.count({ where: { partnerTenantId: f.partner.id } })).toBe(1);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(9100);
  });

  it("requires a new review when a prepaid activation quote would now debit the partner wallet", async () => {
    const f = await fixture();
    await purchasePartnerAccountBundle(f.partner.id, f.input, actor, now);
    const [first, second] = await Promise.all([f.customer(), f.customer()]);
    const review = await reviewYearlyCustomerAccount(f.partner.id, second.id, "activate", now);
    expect(review.terms).toMatchObject({ funding: "PREPAID", chargedPaise: 0, planId: f.plan.id });

    await activateCustomerAccount(f.partner.id, first.id, actor, now);
    await expect(activateCustomerAccount(f.partner.id, second.id, actor, now, { expectedQuote: review.terms })).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.partnerAccountCharge.count({ where: { customerTenantId: second.id } })).toBe(0);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(9100);

    const replacement = await reviewYearlyCustomerAccount(f.partner.id, second.id, "activate", now);
    expect(replacement.terms).toMatchObject({ funding: "WALLET", chargedPaise: 2600 });
    const activated = await activateCustomerAccount(f.partner.id, second.id, actor, now, { expectedQuote: replacement.terms });
    expect(activated.charge.chargedPaise).toBe(2600);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(6500);
  });

  it("serializes duplicate customer activation and included FULL account allocation", async () => {
    const f = await fixture({ included: 1 });
    const one = await f.customer();
    const results = await Promise.allSettled([1, 2].map(() => activateCustomerAccount(f.partner.id, one.id, actor, now, { allowWalletCharge: false })));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.partnerAccountCharge.count({ where: { customerTenantId: one.id, free: true } })).toBe(1);
    const two = await f.customer();
    await expect(activateCustomerAccount(f.partner.id, two.id, actor, now, { allowWalletCharge: false })).rejects.toMatchObject({ statusCode: 402 });
    expect((await prisma.wallet.findUniqueOrThrow({ where: { id: f.wallet.id } })).balanceCredits).toBe(10000);
  });

  it("enrolls a newly created unpaid customer with exactly seven days, while the disabled gate stays inert", async () => {
    const f = await fixture();
    const one = await f.customer();
    const due = await prisma.$transaction(tx => recordPartnerActivationDeadline(tx, f.partner.id, one.id, now));
    expect(due?.getTime()).toBe(now.getTime() + 7 * day);
    const off = await fixture({ policy: false });
    const legacy = await off.customer();
    expect(await prisma.$transaction(tx => recordPartnerActivationDeadline(tx, off.partner.id, legacy.id, now))).toBeNull();
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: legacy.id } })).partnerActivationDueAt).toBeNull();
  });

  it("suspends only due unpaid children and restores only the automatic unpaid pause after funded activation", async () => {
    const f = await fixture();
    const overdue = await f.customer({ due: now });
    const future = await f.customer({ due: new Date(now.getTime() + 1) });
    const paid = await f.customer({ due: now, paid: true });
    const legacy = await f.customer();
    const manual = await f.customer({ due: now, status: "SUSPENDED" });
    const demo = await f.customer({ due: now });
    await prisma.demoTenant.create({ data: { tenantId: demo.id, createdByPartnerId: f.partner.id, expiresAt: new Date(now.getTime() + day) } });
    const compliance = await f.customer({ due: now, status: "SUSPENDED", auto: now });
    await prisma.complianceEscalation.create({ data: { tenantId: compliance.id, stage: "SUSPEND" } });
    const off = await fixture({ policy: false });
    const disabled = await off.customer({ due: now });
    await suspendUnpaidPartnerCustomers(now);
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: overdue.id } })).toMatchObject({ status: "SUSPENDED", partnerActivationSuspendedAt: now });
    for (const c of [future, paid, legacy, disabled, demo]) expect((await prisma.tenant.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("ACTIVE");
    await activateCustomerAccount(f.partner.id, overdue.id, actor, now);
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: overdue.id } })).toMatchObject({ status: "ACTIVE", partnerActivationDueAt: null, partnerActivationSuspendedAt: null });
    await activateCustomerAccount(f.partner.id, manual.id, actor, now);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: manual.id } })).status).toBe("SUSPENDED");
    await activateCustomerAccount(f.partner.id, compliance.id, actor, now);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: compliance.id } })).status).toBe("SUSPENDED");
    expect(await prisma.auditLog.count({ where: { resourceId: overdue.id, resource: "PartnerCustomerActivation" } })).toBe(2);
  });

  it("keeps a paid account active when deadline processing races payment activation", async () => {
    const f = await fixture({ included: 1 });
    const customer = await f.customer({ due: now });
    await Promise.all([suspendUnpaidPartnerCustomers(now), activateCustomerAccount(f.partner.id, customer.id, actor, now, { allowWalletCharge: false })]);
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({ status: "ACTIVE", partnerActivationDueAt: null, partnerActivationSuspendedAt: null });
    expect(await prisma.partnerAccountCharge.count({ where: { customerTenantId: customer.id } })).toBe(1);
  });
});
