import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tenant: vi.fn(), plans: vi.fn(), plan: vi.fn(), prices: vi.fn(), price: vi.fn(), save: vi.fn(), audit: vi.fn(), transaction: vi.fn(),
  checkoutHistory: vi.fn(), merchantGateways: vi.fn(),
}));
vi.mock("@nexaflow/db", () => {
  const db = {
    tenant: { findUnique: m.tenant }, plan: { findMany: m.plans, findUnique: m.plan },
    partnerRetailPrice: { findMany: m.prices, findUnique: m.price, upsert: m.save }, auditLog: { create: m.audit },
    partnerRetailCheckout: { findMany: m.checkoutHistory },
  };
  return { prisma: { ...db, $transaction: m.transaction }, Prisma: {
    PrismaClientKnownRequestError: class extends Error { code = "test"; },
  } };
});
vi.mock("./partnerMerchantGateway.service", () => ({ listMerchantGateways: m.merchantGateways }));

import { listPartnerRetailPrices, partnerRetailPriceInput, resolveCustomerPlanCatalog, resolvePartnerRetailOfferForCustomer, savePartnerRetailPrice } from "./partnerRetailPricing.service";
import { getPartnerRetailCheckoutCatalog } from "./partnerRetailCheckout.service";
import { CUSTOMER_ANNUAL_PRICE_REVISION } from "./customerCatalogRevision";

const plan = {
  id: "plan-a", name: "GROWTH", displayName: "Growth", description: "Configured entitlement plan", priceInPaisa: 123_400,
  billingCycle: "annual", messageQuota: 100, contactLimit: 100, agentLimit: 2, aiCreditsPerMonth: 0, campaignLimit: 10,
  connectedNumberLimit: 5, chatbotEnabled: true, adsIntegrationEnabled: false, creativeStudioEnabled: false, apiAccessEnabled: true,
};
const date = new Date("2026-11-20T12:00:00Z");
const partner = { id: "partner-a", name: "Partner A", type: "WHITE_LABEL", status: "ACTIVE", partnerTier: { whiteLabel: true, isActive: true } };
const retail = { id: "retail-a", partnerTenantId: partner.id, planId: plan.id, displayName: null, priceInPaisa: 456_700, currency: "INR", isActive: true, updatedAt: date, createdAt: date, updatedByUserId: "owner" };
const input = { partnerTenantId: partner.id, planId: plan.id, updatedByUserId: "owner", priceInPaisa: retail.priceInPaisa, currency: "INR" as const, isActive: true, expectedUpdatedAt: null };

beforeEach(() => {
  vi.resetAllMocks();
  m.tenant.mockImplementation(async ({ where }) => where.id === "customer-a"
    ? { id: "customer-a", type: "BUSINESS", status: "ACTIVE", parentTenantId: partner.id }
    : partner);
  m.plans.mockResolvedValue([plan]);
  m.plan.mockResolvedValue(plan);
  m.prices.mockResolvedValue([{ ...retail, plan }]);
  m.price.mockResolvedValue(null);
  m.save.mockResolvedValue(retail);
  m.audit.mockResolvedValue({ id: "audit-a" });
  m.transaction.mockImplementation(async (fn) => fn({
    tenant: { findUnique: m.tenant }, plan: { findMany: m.plans, findUnique: m.plan },
    partnerRetailPrice: { findMany: m.prices, findUnique: m.price, upsert: m.save }, auditLog: { create: m.audit },
  }));
});

describe("effective software catalogs", () => {
  it("keeps direct Plan prices independent of partner overrides", async () => {
    m.tenant.mockResolvedValueOnce({ id: "direct-a", type: "DIRECT", status: "ACTIVE", parentTenantId: null });
    const result = await resolveCustomerPlanCatalog("direct-a");
    expect(result).toMatchObject({ source: "DIRECT", partnerTenantId: null, plans: [{ id: plan.id, priceInPaisa: plan.priceInPaisa, retailPriceId: null }] });
    expect(m.prices).not.toHaveBeenCalled();
  });

  it("derives managed ownership from the customer and overlays only its parent's price", async () => {
    const result = await resolveCustomerPlanCatalog("customer-a");
    expect(result).toMatchObject({ source: "PARTNER", partnerTenantId: partner.id, plans: [{ id: plan.id, priceInPaisa: retail.priceInPaisa, retailPriceId: retail.id, billingCycle: "annual", connectedNumberLimit: 5 }] });
    expect(m.prices).toHaveBeenCalledWith(expect.objectContaining({ where: { partnerTenantId: partner.id, isActive: true, currency: "INR" } }));
    expect(plan.priceInPaisa).toBe(123_400);
    expect(m.plans).not.toHaveBeenCalled();
  });

  it("keeps a partner-owned legacy offer when the direct catalog publishes a new revision", async () => {
    m.plans.mockResolvedValue([plan, ...Object.entries(CUSTOMER_ANNUAL_PRICE_REVISION).map(([name, terms]) => ({ ...plan, ...terms, name }))]);
    const result = await resolveCustomerPlanCatalog("customer-a");
    expect(result.plans).toEqual([expect.objectContaining({ id: plan.id, priceInPaisa: retail.priceInPaisa, retailPriceId: retail.id })]);
    expect(m.plans).not.toHaveBeenCalled();
  });

  it("shows a published White-label name while retaining the underlying plan and Starter features", async () => {
    const starterPlan = { ...plan, name: "STARTER", displayName: "Free Forever" };
    m.prices.mockResolvedValue([{ ...retail, displayName: "Studio Inbox", plan: starterPlan }]);
    const { plans } = await resolveCustomerPlanCatalog("customer-a");
    expect(plans[0]).toMatchObject({ id: plan.id, name: "STARTER", displayName: "Studio Inbox", connectedNumberLimit: 5 });
    expect(plans[0].features).toContain("WhatsApp shared inbox");
    expect(plans[0].features).not.toContain("Nexa Flow branding");
    m.tenant.mockResolvedValueOnce({ id: "direct-a", type: "DIRECT", status: "ACTIVE", parentTenantId: null });
    m.plans.mockResolvedValue([starterPlan]);
    expect((await resolveCustomerPlanCatalog("direct-a")).plans[0]).toMatchObject({
      displayName: "Free Forever", features: expect.arrayContaining(["Nexa Flow branding"]),
    });
  });

  it("does not substitute platform direct prices when the partner has no published retail offer", async () => {
    m.prices.mockResolvedValue([]);
    expect(await resolveCustomerPlanCatalog("customer-a")).toEqual({ source: "PARTNER", partnerTenantId: partner.id, plans: [] });
    await expect(resolvePartnerRetailOfferForCustomer("customer-a", plan.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.plans).not.toHaveBeenCalled();
  });

  it("fails closed for a suspended parent or a tier without white-label rights", async () => {
    m.tenant.mockResolvedValueOnce({ type: "BUSINESS", status: "ACTIVE", parentTenantId: partner.id }).mockResolvedValueOnce({ ...partner, status: "SUSPENDED" });
    expect((await resolveCustomerPlanCatalog("customer-a")).plans).toEqual([]);
    m.tenant.mockResolvedValueOnce({ type: "BUSINESS", status: "ACTIVE", parentTenantId: partner.id }).mockResolvedValueOnce({ ...partner, partnerTier: { whiteLabel: false, isActive: true } });
    expect((await resolveCustomerPlanCatalog("customer-a")).plans).toEqual([]);
    expect(m.prices).not.toHaveBeenCalled();
  });

  it("returns a complete offer version for immutable checkout snapshots", async () => {
    expect(await resolvePartnerRetailOfferForCustomer("customer-a", plan.id)).toMatchObject({ partnerTenantId: partner.id, retailPriceId: retail.id, retailPriceUpdatedAt: date, priceInPaisa: retail.priceInPaisa, currency: "INR", billingCycle: "annual" });
    await expect(resolvePartnerRetailOfferForCustomer("customer-a", "other-plan")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("rejects non-customer workspaces and does not offer unsupported billing cycles", async () => {
    m.tenant.mockResolvedValueOnce(partner);
    await expect(resolveCustomerPlanCatalog(partner.id)).rejects.toMatchObject({ statusCode: 403 });
    m.prices.mockResolvedValue([{ ...retail, plan: { ...plan, billingCycle: "quarterly" } }]);
    expect((await resolveCustomerPlanCatalog("customer-a")).plans).toEqual([]);
  });
});

describe("standard reseller billing catalog", () => {
  const reseller = { ...partner, partnerTier: { code: "RESELLER", whiteLabel: false, isActive: true } };
  const managedCustomer = { id: "customer-a", type: "BUSINESS", status: "ACTIVE", parentTenantId: reseller.id };

  it("serves canonical list prices as references exclusively to the active reseller's business clients", async () => {
    m.tenant.mockResolvedValueOnce(managedCustomer).mockResolvedValueOnce(reseller);
    m.plans.mockResolvedValue([plan, { ...plan, id: "quarterly", billingCycle: "quarterly" }]);
    const catalog = await resolveCustomerPlanCatalog(managedCustomer.id);
    expect(catalog).toMatchObject({
      source: "PARTNER", partnerTenantId: reseller.id, partnerCatalogMode: "RESELLER",
      plans: [{ id: plan.id, displayName: plan.displayName, priceInPaisa: plan.priceInPaisa, retailPriceId: null, connectedNumberLimit: 5 }],
    });
    expect(catalog.plans).toHaveLength(1);
    expect(m.prices).not.toHaveBeenCalled();

    m.tenant.mockResolvedValueOnce(managedCustomer).mockResolvedValueOnce({ ...reseller, status: "SUSPENDED" });
    expect(await resolveCustomerPlanCatalog(managedCustomer.id)).toEqual({ source: "PARTNER", partnerTenantId: reseller.id, plans: [] });
  });

  it("offers neither a merchant gateway nor any purchasable retail offer for those plans", async () => {
    m.tenant.mockResolvedValueOnce(managedCustomer).mockResolvedValueOnce(reseller);
    await expect(resolvePartnerRetailOfferForCustomer(managedCustomer.id, plan.id)).rejects.toMatchObject({ statusCode: 404 });
    m.tenant.mockResolvedValueOnce(managedCustomer).mockResolvedValueOnce(reseller);
    m.checkoutHistory.mockResolvedValue([]);
    expect(await getPartnerRetailCheckoutCatalog(managedCustomer.id)).toEqual({ enabled: false, plans: [], gateways: [], checkouts: [] });
    expect(m.merchantGateways).not.toHaveBeenCalled();
  });
});

describe("partner retail configuration", () => {
  it("keeps the retail catalog and price editing locked before the first White-label fee is paid", async () => {
    const unpaid = { ...partner, partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: null };
    m.tenant.mockResolvedValueOnce(unpaid).mockResolvedValueOnce(unpaid);
    await expect(listPartnerRetailPrices(partner.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(savePartnerRetailPrice(input)).rejects.toMatchObject({ statusCode: 403 });
    m.tenant.mockResolvedValueOnce({ id: "customer-a", type: "BUSINESS", status: "ACTIVE", parentTenantId: partner.id })
      .mockResolvedValueOnce(unpaid);
    await expect(resolveCustomerPlanCatalog("customer-a")).resolves.toEqual({
      source: "PARTNER", partnerTenantId: partner.id, plans: [],
    });
    expect(m.save).not.toHaveBeenCalled();
    expect(m.prices).not.toHaveBeenCalled();
  });

  it("reads saved drafts only within the authenticated partner scope", async () => {
    m.prices.mockResolvedValue([{ ...retail, displayName: "Studio Inbox" }]);
    const result = await listPartnerRetailPrices(partner.id);
    expect(result.plans[0]).toMatchObject({ displayName: "Growth", retailPrice: { id: retail.id, displayName: "Studio Inbox" } });
    expect(m.prices).toHaveBeenCalledWith(expect.objectContaining({ where: { partnerTenantId: partner.id } }));
  });

  it("saves a price and audit atomically without modifying the shared Plan or historical documents", async () => {
    const result = await savePartnerRetailPrice(input);
    expect(result.id).toBe(retail.id);
    expect(m.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(m.save).toHaveBeenCalledWith({ where: { partnerTenantId_planId: { partnerTenantId: partner.id, planId: plan.id } }, create: { partnerTenantId: partner.id, planId: plan.id, priceInPaisa: retail.priceInPaisa, currency: "INR", isActive: true, updatedByUserId: "owner" }, update: { priceInPaisa: retail.priceInPaisa, currency: "INR", isActive: true, updatedByUserId: "owner" } });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: partner.id, userId: "owner", resource: "PartnerRetailPrice", action: "CREATE" }) }));
  });

  it("refuses stale edits and treats an identical retried save as idempotent", async () => {
    m.price.mockResolvedValue(retail);
    await expect(savePartnerRetailPrice({ ...input, priceInPaisa: 100, expectedUpdatedAt: null })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.save).not.toHaveBeenCalled();
    expect(await savePartnerRetailPrice(input)).toEqual(retail);
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("saves and clears a name without clearing it for older price clients", async () => {
    const existing = { ...retail, displayName: "Studio Inbox" };
    m.price.mockResolvedValue(existing);
    const matched = { ...input, expectedUpdatedAt: date.toISOString() };
    await savePartnerRetailPrice({ ...matched, priceInPaisa: 456_701 });
    expect(m.save.mock.lastCall?.[0].update).not.toHaveProperty("displayName");
    await savePartnerRetailPrice({ ...matched, displayName: "   Studio   Growth  " });
    expect(m.save.mock.lastCall?.[0].update).toMatchObject({ displayName: "Studio Growth" });
    await savePartnerRetailPrice({ ...matched, displayName: "   " });
    expect(m.save.mock.lastCall?.[0].update).toMatchObject({ displayName: null });
  });

  it("requires a current white-label tier and an existing supported Plan", async () => {
    m.tenant.mockResolvedValueOnce({ ...partner, partnerTier: { whiteLabel: false, isActive: true } });
    await expect(savePartnerRetailPrice(input)).rejects.toMatchObject({ statusCode: 403 });
    m.plan.mockResolvedValueOnce(null);
    await expect(savePartnerRetailPrice(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.save).not.toHaveBeenCalled();
  });

  it("rolls a config save back when transactional auditing fails", async () => {
    m.audit.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(savePartnerRetailPrice(input)).rejects.toThrow("audit unavailable");
  });

  it("rejects negative, fractional, excessive, foreign-currency and cross-tenant payloads", () => {
    const valid = { priceInPaisa: 10_000, currency: "INR", isActive: false, expectedUpdatedAt: null };
    for (const patch of [{ priceInPaisa: -1 }, { priceInPaisa: 0.1 }, { priceInPaisa: 1_000_000_001 }, { currency: "USD" }, { partnerTenantId: "foreign" }, { displayName: "a".repeat(81) }, { displayName: "Two\nlines" }]) {
      expect(partnerRetailPriceInput.safeParse({ ...valid, ...patch }).success).toBe(false);
    }
    expect(partnerRetailPriceInput.parse(valid).isActive).toBe(false);
  });
});
