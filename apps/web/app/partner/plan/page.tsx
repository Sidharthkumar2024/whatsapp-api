"use client";

// Partner portal → Partner plan: your tier, what each customer account costs,
// trials and free accounts left, wallet balance, renewals due and charges.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Tier {
  name: string; description: string | null; feePaise: number; termMonths: number; whiteLabel: boolean;
  basicPricePaise: number; fullPricePaise: number; freeAccounts: number; maxTrials: number; trialDays: number;
  referralPercent: number; referralMonths: number; volumeDiscounts: Array<{ minPaidCustomers: number; percent: number }>; conditions: string | null;
}
interface Quote { chargedPaise: number; discountPercent: number }
interface Status {
  tier: Tier | null;
  wallet: { balanceCredits: number; creditLimit: number; billingMode: string } | null;
  paidCustomers?: number; activeTrials?: number; trialsLeft?: number; freeAccountsUsed?: number; freeAccountsLeft?: number;
  renewalsDueIn30Days?: number; prices?: { BASIC: Quote; FULL: Quote };
}
interface Charge { id: string; kind: string; level: string; chargedPaise: number; listPricePaise: number; discountPercent: number; free: boolean; periodEnd: string; createdAt: string; customerTenantId: string }

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function PartnerPlanPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const [status, setStatus] = useState<Status | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api.get<Status>("/api/v1/partner/program").then(setStatus).catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load your partner plan."));
    api.get<Charge[]>("/api/v1/partner/account-charges").then(setCharges).catch(() => setCharges([]));
  }, [user]);

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  const tier = status?.tier;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Partner plan</h1>
        <p className="text-sm text-slate-500">Your partner tier, what each customer account costs, and what you have used.</p>
      </header>
      {err && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {status && !tier && (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">No partner tier is assigned yet. Customers you create are not charged per account until NexaFlow assigns your tier.</p>
      )}
      {tier && status && (
        <div className="space-y-6">
          <section className="grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-4 md:col-span-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{tier.whiteLabel ? "White-label" : "NexaFlow brand"}</p>
              <h2 className="text-xl font-semibold text-slate-900">{tier.name}</h2>
              {tier.description && <p className="text-sm text-slate-600">{tier.description}</p>}
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-slate-500">Tier fee</dt><dd className="font-medium">{tier.feePaise ? `${rupees(tier.feePaise)} per ${tier.termMonths} months` : "Free"}</dd></div>
                <div><dt className="text-slate-500">Basic account (inbox + bulk)</dt><dd className="font-medium">{rupees(tier.basicPricePaise)} / year</dd></div>
                <div><dt className="text-slate-500">Full account (everything + API)</dt><dd className="font-medium">{rupees(tier.fullPricePaise)} / year</dd></div>
                <div><dt className="text-slate-500">Free basic accounts per term</dt><dd className="font-medium">{tier.freeAccounts}</dd></div>
                {tier.referralPercent > 0 && <div><dt className="text-slate-500">Referral share</dt><dd className="font-medium">{tier.referralPercent}% for {tier.referralMonths} months</dd></div>}
                {tier.volumeDiscounts.length > 0 && (
                  <div className="col-span-2"><dt className="text-slate-500">Volume discounts</dt><dd className="font-medium">{tier.volumeDiscounts.map((d) => `${d.percent}% from ${d.minPaidCustomers} paid customers`).join(" · ")}</dd></div>
                )}
              </dl>
              {tier.conditions && <p className="mt-3 text-xs text-slate-500">Conditions: {tier.conditions}</p>}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">Partner wallet</p>
              <p className="text-2xl font-semibold text-slate-900">{rupees(status.wallet?.balanceCredits ?? 0)}</p>
              <p className="mt-1 text-xs text-slate-500">Account prices are debited from this wallet when you activate or renew a customer.</p>
              <Link href="/partner/wallet" className="mt-2 inline-block text-sm font-semibold text-emerald-700 underline">Wallet & recharge</Link>
            </div>
          </section>

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Paid customers", status.paidCustomers ?? 0],
              ["Trials running", `${status.activeTrials ?? 0} of ${tier.maxTrials}`],
              ["Free accounts left", `${status.freeAccountsLeft ?? 0} of ${tier.freeAccounts}`],
              ["Renewals due in 30 days", status.renewalsDueIn30Days ?? 0],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="text-xl font-semibold text-slate-900">{value}</p>
              </div>
            ))}
          </section>

          {status.prices && (
            <p className="text-sm text-slate-600">
              Your next account costs {rupees(status.prices.BASIC.chargedPaise)} (basic) or {rupees(status.prices.FULL.chargedPaise)} (full) for a year
              {status.prices.FULL.discountPercent > 0 ? `, including your ${status.prices.FULL.discountPercent}% volume discount` : ""}.
              New customers start with a {tier.trialDays}-day trial; activate them from <Link href="/partner/customers" className="font-semibold text-emerald-700 underline">Customers</Link>.
            </p>
          )}

          <section>
            <h2 className="mb-2 text-base font-semibold text-slate-900">Account charges</h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Level</th><th className="px-3 py-2">Charged</th><th className="px-3 py-2">Covers until</th></tr>
                </thead>
                <tbody>
                  {charges.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">No account charges yet.</td></tr>}
                  {charges.map((c) => (
                    <tr key={c.id} className="border-t border-slate-100">
                      <td className="px-3 py-2">{new Date(c.createdAt).toLocaleDateString("en-IN")}</td>
                      <td className="px-3 py-2">{c.kind === "ACTIVATION" ? "Activation" : c.kind === "RENEWAL" ? "Renewal" : "Upgrade"}</td>
                      <td className="px-3 py-2">{c.level === "BASIC" ? "Basic" : "Full"}</td>
                      <td className="px-3 py-2">{c.free ? "Free account" : `${rupees(c.chargedPaise)}${c.discountPercent ? ` (${c.discountPercent}% off ${rupees(c.listPricePaise)})` : ""}`}</td>
                      <td className="px-3 py-2">{new Date(c.periodEnd).toLocaleDateString("en-IN")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </PartnerShell>
  );
}
