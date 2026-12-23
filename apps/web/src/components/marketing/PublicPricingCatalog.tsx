"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { fallbackPublicPlans, type PublicPlan } from "./pricingCatalog";

type Catalog = {
  plans: PublicPlan[];
  status: "loading" | "live" | "unavailable";
  cycle?: string;
  setCycle?: (value: string) => void;
};

const initialCatalog: Catalog = { plans: fallbackPublicPlans(), status: "loading" };
const CatalogContext = createContext(initialCatalog);

export function PublicPricingCatalog({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [cycle, setCycle] = useState("monthly");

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

  return <CatalogContext.Provider value={{ ...catalog, cycle, setCycle, plans: catalog.plans.filter(p => p.priceInPaisa === 0 || p.billingCycle === cycle) }}>{children}</CatalogContext.Provider>;
}

export function usePublicPricingCatalog() {
  return useContext(CatalogContext);
}
