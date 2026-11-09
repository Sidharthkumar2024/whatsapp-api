"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";
import { pricingSignupHref } from "../../lib/billingIntent";
import { customerPortalHref } from "../../lib/portalLinks";
import { CheckList } from "./MarketingShell";
import {
  billingLabel,
  fallbackPublicPlans,
  formatCurrencyFromPaisa,
  isCustomPlan,
  type PublicPlan,
} from "./pricingCatalog";

export function PricingPlans({
  compact = false,
  showSourceNote = false,
  segment = "primary",
}: {
  compact?: boolean;
  showSourceNote?: boolean;
  segment?: "primary" | "services" | "all";
}) {
  const fallback = useMemo(() => fallbackPublicPlans(), []);
  const [plans, setPlans] = useState<PublicPlan[]>(fallback);
  const [source, setSource] = useState<"live" | "fallback">("fallback");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.get<PublicPlan[]>("/api/v1/pricing/plans", {
          auth: false,
        });
        if (cancelled) return;
        if (data.length > 0) {
          setPlans(data);
          setSource("live");
        }
      } catch (err) {
        if (cancelled) return;
        setSource("fallback");
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Live pricing is temporarily unavailable.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const segmentPlans =
    segment === "primary"
      ? plans.filter((plan) => ["STARTER", "GROWTH", "PRO"].includes(plan.name))
      : segment === "services"
        ? plans.filter((plan) => ["ENTERPRISE", "CUSTOM"].includes(plan.name))
        : plans;
  const visiblePlans = compact ? segmentPlans.slice(0, 3) : segmentPlans;
  const preferredFeaturedIndex = visiblePlans.findIndex(
    (plan) => plan.name === "PRO" || plan.displayName.toLowerCase() === "standard",
  );
  const featuredIndex =
    preferredFeaturedIndex >= 0
      ? preferredFeaturedIndex
      : Math.min(1, Math.max(0, visiblePlans.length - 1));

  return (
    <div>
      {showSourceNote ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            {source === "live"
              ? "Pricing is loaded from the SuperAdmin plan catalog."
              : "Showing fallback pricing until the API is reachable."}
          </span>
          {error ? <span className="text-amber-700">{error}</span> : null}
        </div>
      ) : null}
      <div
        className={
          compact
            ? "grid gap-4 lg:grid-cols-3"
            : segment === "primary"
              ? "grid gap-4 md:grid-cols-3"
              : segment === "services"
                ? "grid gap-4 md:grid-cols-2"
                : "grid gap-4 md:grid-cols-2 xl:grid-cols-5"
        }
      >
        {visiblePlans.map((plan, index) => {
          const featured = index === featuredIndex && visiblePlans.length > 1;
          const custom = isCustomPlan(plan);
          const price = formatCurrencyFromPaisa(plan.priceInPaisa);
          return (
            <div
              key={plan.id}
              className={`rounded-[18px] border p-6 ${
                featured
                  ? "border-[#9bbff2] bg-white shadow-[0_20px_55px_rgba(23,105,224,.13)]"
                  : "border-[#e3eaf2] bg-white shadow-[0_1px_2px_rgba(18,18,26,.03)]"
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg font-semibold text-slate-950">
                    {plan.displayName}
                  </h3>
                  <p className="mt-2 min-h-[72px] text-sm leading-6 text-slate-600">
                    {plan.description ??
                      "Managed from the SuperAdmin plan catalog."}
                  </p>
                </div>
                {featured ? (
                  <span className="rounded-md bg-[#eaf2ff] px-2 py-1 text-xs font-semibold text-[#1769e0]">
                    Most popular
                  </span>
                ) : null}
              </div>
              <div className="mt-6 text-3xl font-semibold tracking-tight text-slate-950">
                {custom ? `${price}+` : price}
                {custom ? (
                  <span className="text-sm font-medium text-slate-500">
                    {" "}
                    starting
                  </span>
                ) : (
                  <span className="text-sm font-medium text-slate-500">
                    {" "}
                    /{billingLabel(plan.billingCycle)}
                  </span>
                )}
              </div>
              <a
                href={custom ? "/contact-us" : customerPortalHref(plan.priceInPaisa === 0 ? "/signup" : pricingSignupHref(plan.name))}
                className={`mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-3 text-sm font-semibold ${
                  featured
                    ? "bg-[#1769e0] text-white hover:bg-[#125cc7]"
                    : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                {custom ? "Talk to sales" : plan.priceInPaisa === 0 ? "Create free workspace" : "Start free to request this plan"}
                <ArrowRight className="h-4 w-4" />
              </a>
              {!custom && plan.priceInPaisa > 0 && (
                <p className="mt-2 text-xs leading-5 text-slate-500">Create a free workspace first, then request this paid plan from Billing for platform review.</p>
              )}
              <div className="mt-6">
                <CheckList items={plan.features} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
