"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { periodSaving } from "../../lib/planSavings";
import { fallbackPublicPlans, lifetimeOffer, type PublicPlan } from "./pricingCatalog";

type Catalog = {
  plans: PublicPlan[];
  status: "loading" | "live" | "unavailable";
  /** The one-time sale plan, while it is on sale. */
  offer?: PublicPlan | null;
  cycle?: string;
  setCycle?: (value: string) => void;
  savings?: { quarterly: number; annual: number };
};

// Plans saved as "yearly" or "annual" belong to the same yearly period.
const billingPeriod = (plan: PublicPlan) => ["annual", "yearly"].includes(plan.billingCycle.toLowerCase()) ? "annual" : plan.billingCycle.toLowerCase();

const initialCatalog: Catalog = { plans: fallbackPublicPlans(), status: "loading" };
const CatalogContext = createContext(initialCatalog);

export function PublicPricingCatalog({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [chosenCycle, setCycle] = useState<string | null>(null);
  // Until the visitor chooses, open on a period that actually has paid plans.
  const cycle = chosenCycle ?? ["monthly", "quarterly", "annual"].find(period => catalog.plans.some(p => p.priceInPaisa > 0 && !["ENTERPRISE", "CUSTOM"].includes(p.name) && billingPeriod(p) === period)) ?? "monthly";

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const plans = await api.get<PublicPlan[]>("/api/v1/pricing/plans", { auth: false, signal: controller.signal });
        if (!controller.signal.aborted && plans.length > 0) {
          setCatalog({ plans, status: "live" });
          return;
        }
      } catch {
        // Keep the free signup path available when the catalog is unreachable.
      }

      if (!controller.signal.aborted) {
        setCatalog((current) => ({ ...current, status: "unavailable" }));
      }
    }

    void load();
    return () => controller.abort();
  }, []);

  return <CatalogContext.Provider value={{ ...catalog, offer: lifetimeOffer(catalog.plans), cycle, setCycle, savings: { quarterly: periodSaving(catalog.plans, "quarterly"), annual: periodSaving(catalog.plans, "annual") }, plans: catalog.plans.filter(p => p.priceInPaisa === 0 || billingPeriod(p) === cycle) }}>{children}</CatalogContext.Provider>;
}

export function usePublicPricingCatalog() {
  return useContext(CatalogContext);
}
