import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { saveMerchantGateway, updatePartnerMerchantTax } from "./partnerMerchantGateway.service";
import { beginPartnerRetailCheckout, checkPartnerRetailCheckout, assertMerchantPaymentMatches, getPartnerRetailCheckoutCatalog, reconcilePartnerMerchantWebhook } from "./partnerRetailCheckout.service";
import { createSecret, deleteSecret, getSecret, listSecrets, resolveSecretValue, revealSecret, rotateSecret, testSecret, updateSecret } from "./secretVault.service";
import { createMerchantIntent, findSwiftUpiIntent } from "./partnerMerchantClient";

const provider = vi.hoisted(() => ({ orders: new Map<string, { id: string; reference: string; amountInPaisa: number; currency: string; paid: boolean; failed: boolean; live: boolean; paymentUrl: string }>() }));
vi.mock("./partnerMerchantClient", async importOriginal => {
  const original = await importOriginal<typeof import("./partnerMerchantClient")>();
  return { ...original, createMerchantIntent: vi.fn(async (_credentials, intent) => {
    const row = { id: `merchant_${intent.id}`, reference: intent.id, amountInPaisa: intent.amountInPaisa, currency: intent.currency, paid: false, failed: false, live: false, paymentUrl: "https://payments.example.test/pay/example" };
    provider.orders.set(row.id, row); return row;
  }), checkMerchantIntent: vi.fn(async (_credentials, id) => {
    const row = provider.orders.get(id); if (!row) throw new Error("Unknown mock merchant order"); return row;
  }), findSwiftUpiIntent: vi.fn(async (_credentials, reference) => provider.orders.get(`merchant_${reference}`) ?? null) };
});
vi.mock("../lib/redis", () => ({ invalidateAuthContext: vi.fn() }));

const gated = process.env.NEXAFLOW_COMMERCE_DB_TEST === "1";
describe.skipIf(!gated)("partner retail payment on isolated PostgreSQL", () => {
  let partnerId: string, customerId: string, otherCustomerId: string, actorId: string, credentialId: string, planId: string, tierId: string;
  const prefix = `retail-verification-${randomUUID()}`;
  const customerDomain = `customer.${prefix}.example.test`;
  const partnerDomain = `partner.${prefix}.example.test`;

  async function brandDomain(tenantId: string, domain: string, verified: boolean) {
    await prisma.domain.create({ data: {
      tenantId, partnerTenantId: tenantId === partnerId ? null : partnerId, domain, portalType: "CUSTOMER", isPrimary: true,
      verificationToken: randomUUID(), cnameHost: domain, cnameValue: "cname.example.test", txtHost: `_verify.${domain}`, txtValue: "fixture",
      ...(verified ? { status: "LIVE" as const, dnsStatus: "TXT_VERIFIED" as const, sslStatus: "ACTIVE" as const } : {}),
    } });
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (url.hostname !== "127.0.0.1" || url.port !== "55432" || !url.pathname.startsWith("/nexaflow_commerce_")) throw new Error("An isolated local commerce database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (!override) continue;
      const target = new URL(override);
      if (target.hostname !== url.hostname || target.port !== url.port || target.pathname !== url.pathname) throw new Error("Database overrides must point to the same isolated local commerce database.");
    }
    vi.stubEnv("PARTNER_RETAIL_CHECKOUT_ENABLED", "true");
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
    vi.stubEnv("WEB_URL", "https://canonical.example.test");
    const tier = await prisma.partnerTier.create({ data: { code: prefix, name: "Verification tier", whiteLabel: true, freeAccounts: 1, basicPricePaise: 50000, fullPricePaise: 100000 } }); tierId = tier.id;
    const plan = await prisma.plan.create({ data: { name: "GROWTH", displayName: prefix, priceInPaisa: 599900, billingCycle: "annual", partnerLevel: "BASIC", messageQuota: 1000, contactLimit: 1000, agentLimit: 3, aiCreditsPerMonth: 0, campaignLimit: 10 } }); planId = plan.id;
    const partner = await prisma.tenant.create({ data: { name: prefix, type: "WHITE_LABEL", partnerTierId: tierId, partnerTierSince: new Date() } }); partnerId = partner.id;
    const customer = await prisma.tenant.create({ data: { name: `${prefix}-customer`, type: "BUSINESS", parentTenantId: partnerId } }); customerId = customer.id;
    const other = await prisma.tenant.create({ data: { name: `${prefix}-other`, type: "BUSINESS", parentTenantId: partnerId } }); otherCustomerId = other.id;
    await brandDomain(partnerId, partnerDomain, true);
    await brandDomain(customerId, customerDomain, true);
    await brandDomain(otherCustomerId, `unverified.${prefix}.example.test`, false);
    const actor = await prisma.user.create({ data: { tenantId: customerId, name: "Verification admin", email: `${prefix}@example.test`, password: "not-a-login-hash", role: "BUSINESS_ADMIN" } }); actorId = actor.id;
    await prisma.subscription.create({ data: { tenantId: customerId, planId, isTrial: true, trialEndsAt: new Date(Date.now() + 86400000), currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000) } });
    await prisma.partnerRetailPrice.create({ data: { partnerTenantId: partnerId, planId, displayName: "Studio Inbox", priceInPaisa: 120000, currency: "INR", isActive: true } });
    const gateway = await saveMerchantGateway(partnerId, actorId, { gateway: "SWIFTUPI", enabled: true, mode: "test", apiSecret: "sk_test_verification-only", webhookSecret: "verification-webhook-secret", baseUrl: "https://payments.example.test", issuerName: "Verification partner issuer", taxBps: 0, autoChargeWholesale: false }); credentialId = gateway.id;
  });
  afterAll(async () => {
    if (partnerId) {
      await prisma.partnerAccountCharge.deleteMany({ where: { partnerTenantId: partnerId } });
      await prisma.partnerRetailCheckout.deleteMany({ where: { partnerTenantId: partnerId } });
      await prisma.tenant.deleteMany({ where: { id: { in: [customerId, otherCustomerId, partnerId] } } });
    }
    if (planId) await prisma.plan.delete({ where: { id: planId } });
    if (tierId) await prisma.partnerTier.delete({ where: { id: tierId } });
    vi.unstubAllEnvs(); await prisma.$disconnect();
  });
  it("rejects a stale amount before creating a payment", async () => {
    await expect(beginPartnerRetailCheckout({ tenantId: customerId, userId: actorId, planId, credentialId, expectedAmountInPaisa: 119999, idempotencyKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.partnerRetailCheckout.count({ where: { tenantId: customerId } })).toBe(0);
  });
  it("loads payment history for a standard reseller customer without merchant offers", async () => {
    await prisma.partnerTier.update({ where: { id: tierId }, data: { whiteLabel: false } });
    try {
      await expect(getPartnerRetailCheckoutCatalog(customerId)).resolves.toMatchObject({
        plans: [], gateways: [], checkouts: [],
      });
    } finally {
      await prisma.partnerTier.update({ where: { id: tierId }, data: { whiteLabel: true } });
    }
  });
  it("snapshots the offer name, price and tax and issues one invoice despite later edits and concurrent confirmation", async () => {
    const key = randomUUID();
    const input = { tenantId: customerId, userId: actorId, planId, credentialId, expectedAmountInPaisa: 120000, idempotencyKey: key };
    const opened = await beginPartnerRetailCheckout(input);
    expect(opened).toMatchObject({ status: "PENDING", planDisplayName: "Studio Inbox" });
    expect(createMerchantIntent).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      returnUrl: `https://${customerDomain}/billing/partner-payments?checkout=${opened.id}`,
    }));
    const updatedGateway = await updatePartnerMerchantTax(partnerId, actorId, credentialId, 250);
    expect(updatedGateway).toMatchObject({ id: credentialId, taxBps: 250 });
    expect(await beginPartnerRetailCheckout(input)).toMatchObject({ id: opened.id, amountInPaisa: 120000, taxInPaisa: 0 });
    await expect(checkPartnerRetailCheckout(otherCustomerId, opened.id)).rejects.toMatchObject({ statusCode: 404 });
    await prisma.partnerRetailPrice.updateMany({
      where: { partnerTenantId: partnerId, planId }, data: { displayName: "Studio Inbox Plus", priceInPaisa: 140000 },
    });
    expect((await getPartnerRetailCheckoutCatalog(customerId)).plans[0]).toMatchObject({ displayName: "Studio Inbox Plus" });
    expect(await beginPartnerRetailCheckout(input)).toMatchObject({ id: opened.id, planDisplayName: "Studio Inbox", amountInPaisa: 120000 });
    await saveMerchantGateway(partnerId, actorId, { gateway: "SWIFTUPI", enabled: true, mode: "test", apiSecret: "sk_test_rotated-verification", webhookSecret: "rotated-verification-secret", baseUrl: "https://payments.example.test", issuerName: "New issuer after rotation", taxBps: 0, autoChargeWholesale: false });
    const stored = await prisma.partnerRetailCheckout.findUniqueOrThrow({ where: { id: opened.id } });
    const payment = provider.orders.get(stored.gatewayOrderId!)!; payment.paid = true;
    const results = await Promise.all([checkPartnerRetailCheckout(customerId, opened.id), checkPartnerRetailCheckout(customerId, opened.id)]);
    expect(results.every(row => row.status === "PAID")).toBe(true);
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { tenantId: customerId, planCheckoutId: `partner-retail:${opened.id}` } });
    expect(invoice.amountInPaisa).toBe(120000);
    expect(invoice.renderSnapshot).toMatchObject({ issuerName: "Verification partner issuer", planDisplayName: "Studio Inbox" });
    expect(await prisma.invoice.count({ where: { tenantId: customerId } })).toBe(1);
    expect(await prisma.partnerAccountCharge.count({ where: { customerTenantId: customerId } })).toBe(1);
    expect(await prisma.walletTransaction.count({ where: { tenantId: customerId } })).toBe(0);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: planId } })).priceInPaisa).toBe(599900);
    expect((await prisma.subscription.findFirstOrThrow({ where: { tenantId: customerId, status: "ACTIVE" } })).isTrial).toBe(false);
  });
  it("keeps a captured payment in review without charging an unapproved wallet, then reuses it after funding", async () => {
    await prisma.subscription.create({ data: { tenantId: otherCustomerId, planId, isTrial: true, trialEndsAt: new Date(Date.now() + 86400000), currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000) } });
    const currentCredential = await prisma.secretVaultEntry.findFirstOrThrow({ where: { tenantId: partnerId, scope: "PARTNER", status: "ACTIVE" } });
    await updatePartnerMerchantTax(partnerId, actorId, currentCredential.id, 250);
    const input = { tenantId: otherCustomerId, userId: actorId, planId, credentialId: currentCredential.id, idempotencyKey: randomUUID() };
    await expect(beginPartnerRetailCheckout({ ...input, expectedAmountInPaisa: 140000 })).rejects.toMatchObject({ statusCode: 409 });
    const opened = await beginPartnerRetailCheckout({ ...input, expectedAmountInPaisa: 143500 });
    expect(opened).toMatchObject({ subtotalInPaisa: 140000, taxInPaisa: 3500, amountInPaisa: 143500 });
    expect(createMerchantIntent).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      returnUrl: `https://${partnerDomain}/billing/partner-payments?checkout=${opened.id}`,
    }));
    const stored = await prisma.partnerRetailCheckout.findUniqueOrThrow({ where: { id: opened.id } });
    provider.orders.get(stored.gatewayOrderId!)!.paid = true;
    expect((await checkPartnerRetailCheckout(otherCustomerId, opened.id)).status).toBe("REVIEW");
    expect((await prisma.subscription.findFirstOrThrow({ where: { tenantId: otherCustomerId } })).isTrial).toBe(true);
    expect(await prisma.walletTransaction.count({ where: { tenantId: partnerId } })).toBe(0);
    await prisma.partnerTier.update({ where: { id: tierId }, data: { freeAccounts: 2 } });
    expect((await checkPartnerRetailCheckout(otherCustomerId, opened.id)).status).toBe("PAID");
    expect(await prisma.invoice.count({ where: { tenantId: otherCustomerId } })).toBe(1);
    expect(await prisma.partnerAccountCharge.count({ where: { customerTenantId: otherCustomerId } })).toBe(1);
  });
  it("keeps new payments off until explicit platform activation", async () => {
    vi.stubEnv("PARTNER_RETAIL_CHECKOUT_ENABLED", "false");
    await expect(beginPartnerRetailCheckout({ tenantId: customerId, userId: actorId, planId, credentialId, expectedAmountInPaisa: 140000, idempotencyKey: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    vi.stubEnv("PARTNER_RETAIL_CHECKOUT_ENABLED", "true");
  });

  it("recovers a failed create by immutable reference and falls back to the canonical portal when the branded address is asleep", async () => {
    const price = await prisma.partnerRetailPrice.findFirstOrThrow({ where: { partnerTenantId: partnerId, planId } });
    const currentCredential = await prisma.secretVaultEntry.findFirstOrThrow({ where: { tenantId: partnerId, scope: "PARTNER", status: "ACTIVE" } });
    const row = await prisma.partnerRetailCheckout.create({ data: { tenantId: customerId, partnerTenantId: partnerId, planId, retailPriceId: price.id,
      gateway: "SWIFTUPI", credentialId: currentCredential.id, idempotencyKey: randomUUID(), subtotalInPaisa: 140000,
      taxInPaisa: 0, amountInPaisa: 140000, periodMonths: 12, expiresAt: new Date(Date.now() + 20 * 60_000), createdByUserId: actorId } });
    const remote = { id: `merchant_${row.id}`, reference: row.id, amountInPaisa: row.amountInPaisa, currency: "INR",
      paid: false, failed: false, live: false, paymentUrl: "https://payments.example.test/pay/recovered" };
    vi.mocked(createMerchantIntent).mockImplementationOnce(async () => {
      provider.orders.set(remote.id, remote);
      throw new Error("The merchant created the order but the response was lost.");
    });
    await prisma.tenant.update({ where: { id: partnerId }, data: { domainAsleepSince: new Date() } });
    try {
      expect(await checkPartnerRetailCheckout(customerId, row.id)).toMatchObject({ status: "PENDING", paymentUrl: remote.paymentUrl });
      expect(createMerchantIntent).toHaveBeenLastCalledWith(expect.objectContaining({ apiSecret: "sk_test_rotated-verification" }), expect.objectContaining({
        id: row.id, returnUrl: `https://canonical.example.test/billing/partner-payments?checkout=${row.id}`,
      }));
      expect(findSwiftUpiIntent).toHaveBeenLastCalledWith(expect.objectContaining({ apiSecret: "sk_test_rotated-verification" }), row.id);
      expect((await prisma.partnerRetailCheckout.findUniqueOrThrow({ where: { id: row.id } })).gatewayOrderId).toBe(remote.id);
    } finally {
      await prisma.tenant.update({ where: { id: partnerId }, data: { domainAsleepSince: null } });
    }
  });
  it("keeps immutable merchant credentials out of every generic vault operation", async () => {
    const context = { scope: "PARTNER" as const, tenantId: partnerId };
    for (const read of [getSecret, revealSecret, testSecret, deleteSecret]) await expect(read(context, credentialId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(rotateSecret(context, credentialId, "mutated-secret")).rejects.toMatchObject({ statusCode: 403 });
    await expect(updateSecret(context, credentialId, { label: "Ordinary secret" })).rejects.toMatchObject({ statusCode: 403 });
    expect(await resolveSecretValue(context, credentialId)).toBeNull();
    expect((await listSecrets(context, { includeDisabled: true })).some(row => row.id === credentialId)).toBe(false);
    await expect(createSecret(context, { provider: "CUSTOM", label: " partner merchant checkout: SWIFTUPI", value: "spoofed-value" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(createSecret(context, { provider: "CUSTOM", label: "Ordinary key", value: "spoofed-value", metadata: { purpose: "PARTNER_MERCHANT_CHECKOUT" } })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("does not open a new payment at an expired snapshot, and recovers a signed late capture by reference", async () => {
    const price = await prisma.partnerRetailPrice.findFirstOrThrow({ where: { partnerTenantId: partnerId, planId } });
    const row = await prisma.partnerRetailCheckout.create({ data: { tenantId: customerId, partnerTenantId: partnerId, planId, retailPriceId: price.id, gateway: "SWIFTUPI", credentialId, idempotencyKey: randomUUID(), subtotalInPaisa: 100000, taxInPaisa: 0, amountInPaisa: 100000, periodMonths: 12, expiresAt: new Date(Date.now() - 60000), createdByUserId: actorId } });
    const before = vi.mocked(createMerchantIntent).mock.calls.length;
    await expect(checkPartnerRetailCheckout(customerId, row.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(vi.mocked(createMerchantIntent).mock.calls.length).toBe(before);
    const providerId = `merchant_${row.id}`;
    provider.orders.set(providerId, { id: providerId, reference: row.id, amountInPaisa: row.amountInPaisa, currency: "INR", paid: true, failed: false, live: false, paymentUrl: "https://payments.example.test/pay/late" });
    await checkPartnerRetailCheckout(customerId, row.id);
    expect(findSwiftUpiIntent).toHaveBeenLastCalledWith(expect.objectContaining({ apiSecret: "sk_test_verification-only" }), row.id);
    await reconcilePartnerMerchantWebhook(partnerId, credentialId, providerId);
    expect((await prisma.partnerRetailCheckout.findUniqueOrThrow({ where: { id: row.id } })).paidAt).not.toBeNull();
    expect(await prisma.invoice.count({ where: { tenantId: customerId, planCheckoutId: `partner-retail:${row.id}` } })).toBe(1);
  });
  it("refuses a payment from a different merchant reference, amount or mode", () => {
    const row = { id: "checkout-one", gatewayOrderId: "order-one", amountInPaisa: 10000, currency: "INR" };
    const result = { id: "order-one", reference: "checkout-one", amountInPaisa: 10000, currency: "INR", live: false, paid: true, failed: false, paymentUrl: null };
    const credentials = { gateway: "SWIFTUPI" as const, enabled: true, mode: "test" as const, apiSecret: "sk_test_verification", webhookSecret: "verification-webhook", issuerName: "Issuer", taxBps: 0, autoChargeWholesale: false };
    for (const change of [{ reference: "another-checkout" }, { id: "another-order" }, { amountInPaisa: 9999 }, { currency: "USD" }, { live: true }]) expect(() => assertMerchantPaymentMatches(row, { ...result, ...change }, credentials)).toThrow();
  });
});
