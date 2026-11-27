"use client";

import { ArrowRight } from "lucide-react";
import { pricingSignupHref } from "../../lib/billingIntent";
import { customerPortalHref } from "../../lib/portalLinks";
import { CheckList } from "./CheckList";
import { usePublicPricingCatalog } from "./PublicPricingCatalog";
import {
  billingLabel,
  formatCurrencyFromPaisa,
  isCustomPlan,
} from "./pricingCatalog";

export function PricingPlans({
  segment = "primary",
}: {
  segment?: "primary" | "services" | "all";
}) {
  const { plans, status } = usePublicPricingCatalog();

  const visiblePlans =
    segment === "primary"
      ? plans.filter((plan) => ["STARTER", "SOLO", "GROWTH", "PRO"].includes(plan.name))
      : segment === "services"
        ? plans.filter((plan) => ["ENTERPRISE", "CUSTOM"].includes(plan.name))
        : plans;
  if (segment === "services" && visiblePlans.length === 0) {
    return (
      <div className="rounded-2xl border border-[#e4e4eb] bg-white p-6 text-center">
        <a href="/contact-us" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#34571b] px-5 py-3 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
          Ask about enterprise pricing
        </a>
      </div>
    );
  }

  return (
    <div>
      {segment !== "services" && status === "unavailable" && (
        <p role="status" className="mb-5 rounded-xl border border-[#e5d8b9] bg-[#fffbef] px-4 py-3 text-sm text-[#634916]">
          Paid plans are temporarily unavailable. You can still create a free account.
        </p>
      )}
      <div
        className={
          segment === "primary"
            ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
            : segment === "services"
              ? "grid gap-4 md:grid-cols-2"
              : "grid gap-4 md:grid-cols-2 xl:grid-cols-5"
        }
      >
        {visiblePlans.map((plan) => {
          const custom = isCustomPlan(plan);
          const price = formatCurrencyFromPaisa(plan.priceInPaisa);
          return (
            <article key={plan.id} className="flex flex-col rounded-[18px] border border-[#e0e7d9] bg-white p-5 shadow-[0_1px_2px_rgba(18,18,26,.03)] sm:p-6">
              <h3 className="text-lg font-semibold text-slate-950">{plan.displayName}</h3>
              {plan.description && <p className="mt-2 text-sm leading-6 text-slate-600">{plan.description}</p>}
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
              {!custom && plan.priceInPaisa > 0 && <p className="mt-1 text-xs text-slate-600">Before applicable GST</p>}
              <a
                href={custom ? "/contact-us" : customerPortalHref(plan.priceInPaisa === 0 ? "/signup" : pricingSignupHref(plan.name))}
                className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#34571b] px-4 py-3 text-center text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]"
              >
                {custom ? "Talk to sales" : plan.priceInPaisa === 0 ? "Create free account" : "Start free to request this plan"}
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </a>
              {!custom && plan.priceInPaisa > 0 && (
                <p className="mt-2 text-xs leading-5 text-slate-500">Create a free account first, then request this paid plan from Billing for platform review.</p>
              )}
              <div className="mt-6">
                <CheckList items={plan.features} />
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
