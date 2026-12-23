"use client";

import { ArrowRight, Check } from "lucide-react";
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
      ? plans.filter((plan) => ["STARTER", "SOLO", "GROWTH", "PRO", "PRO_PLUS"].includes(plan.name))
      : segment === "services"
        ? plans.filter((plan) => ["ENTERPRISE", "CUSTOM"].includes(plan.name))
        : plans;
  if (segment === "services") {
    return (
      <div className="grid items-center gap-10 rounded-[28px] bg-[#0c2b22] p-8 text-white sm:p-12 md:grid-cols-[1.2fr_1fr]">
        <div>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Enterprise</h2>
          <p className="mt-3 max-w-xl leading-7 text-[#c6d9cf]">For several teams, many numbers or a setup of your own. Tell us what you need and we agree these with you before you pay.</p>
          <a href="/contact-us" className="mt-7 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#4ade80] px-6 font-bold text-[#06140e] hover:bg-[#86efac] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            Talk to our support team<ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>
        <ul className="grid gap-3">{["Team size and account limits", "Moving contacts and templates", "Roles and access", "Setup and support"].map((line) => <li key={line} className="flex items-center gap-3 rounded-2xl bg-white/10 px-5 py-4 font-semibold"><Check aria-hidden="true" className="h-5 w-5 shrink-0 text-[#4ade80]" />{line}</li>)}</ul>
      </div>
    );
  }

  return (
    <div>
      {status === "unavailable" && (
        <p role="status" className="mb-5 rounded-xl border border-[#e5d8b9] bg-[#fffbef] px-4 py-3 text-sm text-[#634916]">
          Paid plans are temporarily unavailable. You can still create a free account.
        </p>
      )}
      <div
        className={
          segment === "primary"
            ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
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
                href={custom ? "/contact-us" : customerPortalHref(plan.priceInPaisa === 0 ? "/signup" : pricingSignupHref(plan.id))}
                className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#34571b] px-4 py-3 text-center text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]"
              >
                {custom ? "Talk to sales" : plan.priceInPaisa === 0 ? "Create free account" : "Buy now"}
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </a>
              {!custom && plan.priceInPaisa > 0 && (
                <p className="mt-2 text-xs leading-5 text-slate-500">Create your account, then review the selected plan, tax and payment total in Billing.</p>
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
