import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPartnerPricingCatalog } from "./partnerPricingCatalog.service";
import { CUSTOMER_ANNUAL_PRICE_REVISION } from "./customerCatalogRevision";

const mocks = vi.hoisted(() => ({
  findPlans: vi.fn(), readProgram: vi.fn(), retail: vi.fn(), gateways: vi.fn(), checkoutEnabled: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: { plan: { findMany: mocks.findPlans } } }));
vi.mock("./partnerProgram.service", () => ({ getPartnerProgramStatus: mocks.readProgram }));
vi.mock("./partnerRetailPricing.service", () => ({ listPartnerRetailPrices: mocks.retail }));
vi.mock("./partnerMerchantGateway.service", () => ({ listMerchantGateways: mocks.gateways }));
vi.mock("./partnerRetailCheckout.service", () => ({ partnerRetailCheckoutEnabled: mocks.checkoutEnabled }));
const partner = { id: "partner-fixture", name: "Partner fixture" };
const plan = {
  id: "plan-1", name: "GROWTH", displayName: "Growth", priceInPaisa: 100000, billingCycle: "annual",
  partnerLevel: "BASIC", description: "Example plan", contactLimit: 200, agentLimit: 3,
};
const makeTier = (whiteLabel: boolean) => ({
  code: whiteLabel ? "PAID_WHITE_LABEL" : "RESELLER", name: "Configured tier", isActive: true, whiteLabel,
  feePaise: whiteLabel ? 1500000 : 0, termMonths: 12, volumeDiscounts: [{ minPaidCustomers: 5, percent: 20 }],
  basicPricePaise: 100000, fullPricePaise: 200000, freeAccounts: 1, includedFullAccounts: 0,
});
const program = (whiteLabel: boolean) => ({
  tier: makeTier(whiteLabel), paidCustomers: 6, freeAccountsLeft: 1, includedFullAccountsLeft: 0,
  prices: { BASIC: { chargedPaise: 0 }, FULL: { chargedPaise: 160000 } },
  accountBundles: { remaining: { BASIC: 0, FULL: 0 } },
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.findPlans.mockResolvedValue([plan]);
});

describe("partner sales pricing catalog", () => {
  it("shows the standard plan and keeps the next included account separate from the paid reseller rate", async () => {
    mocks.readProgram.mockResolvedValue(program(false));
    const result = await getPartnerPricingCatalog(partner);
    expect(result).toMatchObject({
      model: "RESELLER",
      plans: [{ id: plan.id, displayName: "Growth", priceInPaisa: 100000, wholesaleLevel: "BASIC", retailPrice: null }],
      wholesale: { BASIC: { listPricePaise: 100000, chargedPaise: 80000, nextChargePaise: 0, discountPercent: 20, includedRemaining: 1 } },
      customerCheckout: { onlineCheckoutEnabled: false, liveGatewayReady: false },
    });
    expect(mocks.retail).not.toHaveBeenCalled();
    expect(mocks.gateways).not.toHaveBeenCalled();
  });

  it("shows this partner's branded offer alongside the independent base price", async () => {
    const retailPrice = { id: "offer", displayName: "Bloom Inbox", priceInPaisa: 129900, currency: "INR", isActive: true, updatedAt: new Date() };
    mocks.readProgram.mockResolvedValue(program(true));
    mocks.retail.mockResolvedValue({ plans: [{ id: plan.id, retailPrice }] });
    mocks.gateways.mockResolvedValue([{ enabled: true, mode: "live", privateField: "never returned" }]);
    mocks.checkoutEnabled.mockReturnValue(true);
    const result = await getPartnerPricingCatalog(partner);
    expect(mocks.retail).toHaveBeenCalledWith(partner.id);
    expect(mocks.gateways).toHaveBeenCalledWith(partner.id);
    expect(result).toMatchObject({
      model: "WHITE_LABEL",
      plans: [{ id: plan.id, displayName: "Growth", priceInPaisa: 100000, retailPrice }],
      customerCheckout: { onlineCheckoutEnabled: true, liveGatewayReady: true },
    });
    expect(JSON.stringify(result)).not.toContain("never returned");
  });

  it("retains an existing partner offer and distinguishes it from the current platform revision", async () => {
    mocks.findPlans.mockResolvedValue([plan, ...Object.entries(CUSTOMER_ANNUAL_PRICE_REVISION).map(([name, terms]) => ({ ...plan, ...terms, name }))]);
    mocks.readProgram.mockResolvedValue(program(true));
    mocks.retail.mockResolvedValue({ plans: [{ id: plan.id, retailPrice: { id: "retained-offer", priceInPaisa: 456_700 } }] });
    mocks.gateways.mockResolvedValue([]); mocks.checkoutEnabled.mockReturnValue(false);
    const result = await getPartnerPricingCatalog(partner);
    expect(result.plans.find(row => row.id === plan.id)).toMatchObject({ platformCatalogStatus: "RETAINED", retailPrice: { priceInPaisa: 456_700 } });
    expect(result.plans.filter(row => row.platformCatalogStatus === "CURRENT")).toHaveLength(3);
  });
});
