"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { fallbackPublicPlans, type PublicPlan } from "./pricingCatalog";

type Catalog = {
  plans: PublicPlan[];
  status: "loading" | "live" | "unavailable";
};

const initialCatalog: Catalog = { plans: fallbackPublicPlans(), status: "loading" };
const CatalogContext = createContext(initialCatalog);

export function PublicPricingCatalog({ children }: { children: ReactNode }) {
  const [catalog, setCatalog] = useState(initialCatalog);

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

  return <CatalogContext.Provider value={catalog}>{children}</CatalogContext.Provider>;
}

export function usePublicPricingCatalog() {
  return useContext(CatalogContext);
}
