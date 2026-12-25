"use client";

// Plan cards (landing v3): a black panel with the price and the button, then
// what the plan includes. Plans, prices and features come from the live
// public catalog (GET /api/v1/pricing/plans), so nothing here can drift from
// Billing. Until it answers, the free plan from the fallback list shows.

import { ArrowRight, Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { usePublicPricingCatalog } from "../PublicPricingCatalog";
import { pricingSignupHref } from "../../../lib/billingIntent";
import styles from "./landing.module.css";
import { SaleOfferStrip } from "./SaleOffer";
import { customerPortalHref } from "../../../lib/portalLinks";
import { billingLabel, formatCurrencyFromPaisa, isCustomPlan, type PublicPlan } from "../pricingCatalog";

const PRIMARY = ["STARTER", "SOLO", "GROWTH", "PRO", "PRO_PLUS"];
const FEATURED = "GROWTH";
const SHOWN = 6;

function Benefit({ text }: { text: string }) {
  return (
    <li className="flex gap-2.5 text-sm leading-5 text-[#3f3f46]">
      <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#22a35a]" />
      {text}
    </li>
  );
}

function PlanCard({ plan }: { plan: PublicPlan }) {
  const [all, setAll] = useState(false);
  const custom = isCustomPlan(plan);
  const free = plan.priceInPaisa === 0;
  const featured = plan.name === FEATURED;
  const href = custom ? "/contact-us" : customerPortalHref(free ? "/signup" : pricingSignupHref(plan.id));
  const shown = plan.features.slice(0, SHOWN);
  const more = plan.features.slice(SHOWN);

  return (
    <article className={`flex flex-col rounded-[26px] border bg-white p-2 ${featured ? `${styles.featured} border-transparent shadow-[0_24px_60px_rgba(10,10,11,.12)]` : "border-[#e6e6ea] shadow-[0_1px_2px_rgba(10,10,11,.04)]"}`}>
      <div className="flex h-[320px] flex-col sm:h-[360px] rounded-[20px] bg-[#0a0a0b] p-4 text-white">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xl font-bold tracking-tight">{plan.displayName}</h3>
        </div>
        <p className="mt-2 text-sm leading-6 text-white/60">{plan.description}</p>
        <p className="mt-auto flex min-h-[66px] flex-col gap-1">
          <span className="text-[1.8rem] font-extrabold tracking-tight">{formatCurrencyFromPaisa(plan.priceInPaisa)}{custom ? "+" : ""}</span>
          <span className="text-sm text-white/55">{custom ? "starting" : `/${billingLabel(plan.billingCycle)}`}</span>
        </p>
        <p className="mt-1 h-4 text-[11px] text-white/45">{!custom && !free ? "Before GST" : ""}</p>
        <a href={href}
          className={`mt-5 inline-flex h-14 shrink-0 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4ade80] ${featured ? "bg-white text-[#0a0a0b] hover:bg-white/85" : "bg-white/10 text-white hover:bg-white/15"}`}>
          {custom ? "Talk to sales" : free ? "Create free account" : `Buy ${plan.displayName}`}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>
      <div className="flex flex-1 flex-col px-4 pb-4 pt-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#8b8b94]">Includes</p>
        <ul className="mt-3 space-y-2.5">
          {shown.map((feature) => <Benefit key={feature} text={feature} />)}
        </ul>
        {more.length > 0 && (
          <div className={styles.collapse} data-open={all}>
            <div><ul className="space-y-2.5 pt-2.5">{more.map((feature) => <Benefit key={feature} text={feature} />)}</ul></div>
          </div>
        )}
        {plan.features.length > SHOWN && (
          <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}
            className="mx-auto mt-4 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#55555f] hover:text-[#0a0a0b]">
            {all ? "Show less" : "View all"}
            <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${all ? "rotate-180" : ""}`} />
          </button>
        )}
        {!custom && !free && (
          <p className="mt-auto pt-4 text-xs leading-5 text-[#6b6b75]">Create your account, then review the total and pay in Billing.</p>
        )}
      </div>
    </article>
  );
}

export function PricingCards({ enterprise = true }: { enterprise?: boolean }) {
  const { plans, offer, status, cycle, setCycle, savings } = usePublicPricingCatalog();
  const visible = plans.filter((plan) => PRIMARY.includes(plan.name));
  return (
    <div>
      <div role="group" aria-label="Billing period" className="mb-4 flex flex-wrap justify-center gap-2">
        {(["monthly", "quarterly", "annual"] as const).map(period => <button key={period} type="button" aria-pressed={cycle === period} onClick={() => setCycle?.(period)} className={`rounded-full border px-5 py-3 text-sm font-semibold ${cycle === period ? "bg-[#113b2c] text-white" : "bg-white text-[#113b2c]"}`}>{period === "monthly" ? "Monthly" : `${period === "quarterly" ? "Quarterly" : "Yearly"}${savings?.[period] ? ` · save ${savings[period]}%` : ""}`}</button>)}
      </div>
      <p className="mb-4 text-center text-sm text-slate-600">Every paid plan has every feature. Pay for the size you need. GST and Meta&apos;s message charges are separate.</p>
      {status === "unavailable" && (
        <p role="status" className="mb-5 rounded-xl border border-[#e5d8b9] bg-[#fffbef] px-4 py-3 text-sm text-[#634916]">
          Paid plans are temporarily unavailable. You can still create a free account.
        </p>
      )}
      {offer && <SaleOfferStrip offer={offer} />}
      <div className={visible.length === 1 ? "mx-auto grid max-w-4xl gap-4 md:grid-cols-2" : `grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${visible.length===5 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
        {visible.map((plan) => <PlanCard key={plan.id} plan={plan} />)}
        {visible.length === 1 && <aside className="flex flex-col justify-center rounded-[26px] border border-[#cfe5d6] bg-gradient-to-br from-[#d9f5e1] to-white p-8">
          <h3 className="text-2xl font-bold tracking-tight text-[#0a0a0b]">Need more people or contacts?</h3>
          <p className="mt-3 leading-7 text-[#4b5563]">Tell us how many people answer chats, how many numbers you use and how many contacts you have. We&apos;ll suggest a plan and share its full price before you pay.</p>
          <a href="/contact-us" className="mt-6 inline-flex min-h-12 items-center gap-2 self-start rounded-xl bg-[#15803d] px-5 font-bold text-white hover:bg-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0f766e]">Ask about paid plans<ArrowRight aria-hidden="true" className="h-4 w-4" /></a>
        </aside>}
      </div>
      {enterprise && <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#113b2c] px-7 py-5 text-white">
        <h3 className="text-xl font-bold">Enterprise</h3>
        <a className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-[#113b2c]" href="/contact-us">Talk to our support team <ArrowRight size={16}/></a>
      </div>}
    </div>
  );
}
