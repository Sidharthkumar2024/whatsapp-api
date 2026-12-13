import { prisma } from "@nexaflow/db";
import { getPartnerProgramStatus } from "./partnerProgram.service";
import { levelOf, quoteYear, type PartnerLevel } from "./partnerPricing";
import { publicPlan } from "./planCatalog.service";
import { listPartnerRetailPrices } from "./partnerRetailPricing.service";
import { listMerchantGateways } from "./partnerMerchantGateway.service";
import { partnerRetailCheckoutEnabled } from "./partnerRetailCheckout.service";
import { selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";

function salesModel(tier: { code: string; whiteLabel: boolean; isActive: boolean } | null) {
  if (!tier?.isActive) return "UNASSIGNED" as const;
  if (tier.whiteLabel) return "WHITE_LABEL" as const;
  if (tier.code === "RESELLER") return "RESELLER" as const;
  if (tier.code === "REFERRAL") return "REFERRAL" as const;
  return "UNASSIGNED" as const;
}

export async function getPartnerPricingCatalog(partner: { id: string; name: string }) {
  const [program, platformPlans] = await Promise.all([
    getPartnerProgramStatus(partner.id),
    prisma.plan.findMany({ orderBy: [{ priceInPaisa: "asc" }, { name: "asc" }, { id: "asc" }] }),
  ]);
  const model = salesModel(program.tier);
  const [retailCatalog, gateways] = model === "WHITE_LABEL" ? await Promise.all([
    listPartnerRetailPrices(partner.id),
    listMerchantGateways(partner.id),
  ]) : [null, []] as const;
  const retailPrices = new Map(retailCatalog?.plans.map(row => [row.id, row.retailPrice]));
  const currentPlans = selectCurrentCustomerCatalogPlans(platformPlans);
  const currentIds = new Set(currentPlans.map(plan => plan.id));
  // Keep an existing partner-owned offer on its immutable entitlement row.
  const visiblePlans = model === "WHITE_LABEL"
    ? platformPlans.filter(plan => currentIds.has(plan.id) || retailPrices.get(plan.id))
    : currentPlans;
  const wholesale = (() => {
    if (!program.tier || !["RESELLER", "WHITE_LABEL"].includes(model)) return null;
    const tier = program.tier;
    const row = (level: PartnerLevel, includedRemaining: number) => {
      const paidRate = quoteYear({ ...tier, freeAccounts: 0, includedFullAccounts: 0 }, level, {
        paidCustomers: program.paidCustomers, freeUsed: 0,
      });
      return {
        listPricePaise: paidRate.listPricePaise,
        chargedPaise: paidRate.chargedPaise,
        discountPercent: paidRate.discountPercent,
        nextChargePaise: program.prices[level].chargedPaise,
        includedRemaining,
        prepaidRemaining: program.accountBundles.remaining[level],
      };
    };
    return {
      BASIC: row("BASIC", program.freeAccountsLeft),
      FULL: row("FULL", program.includedFullAccountsLeft),
    };
  })();

  return {
    model, partnerName: partner.name, currency: "INR" as const,
    tier: program.tier && { name: program.tier.name, feePaise: program.tier.feePaise, termMonths: program.tier.termMonths },
    plans: visiblePlans.map(plan => {
      const price = retailPrices.get(plan.id);
      return {
        ...publicPlan(plan)!,
        platformCatalogStatus: currentIds.has(plan.id) ? "CURRENT" as const : "RETAINED" as const,
        wholesaleLevel: levelOf(plan),
        retailPrice: price ? {
          id: price.id, displayName: price.displayName, priceInPaisa: price.priceInPaisa,
          currency: price.currency, isActive: price.isActive, updatedAt: price.updatedAt,
        } : null,
      };
    }),
    wholesale,
    customerCheckout: {
      onlineCheckoutEnabled: model === "WHITE_LABEL" && partnerRetailCheckoutEnabled(),
      liveGatewayReady: gateways.some(gateway => gateway.enabled && gateway.mode === "live"),
    },
  };
}
