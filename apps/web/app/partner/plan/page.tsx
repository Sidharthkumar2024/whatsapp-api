"use client";

// Partner portal → Partner plan: your tier, what each customer account costs,
// trials and free accounts left, wallet balance, renewals due and charges.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { ManagedResellerAddress } from "../../../src/components/partner/ManagedResellerAddress";
import { api, ApiClientError } from "../../../src/lib/api";
import { SignupPlanPicker } from "../../../src/components/partner/SignupPlanPicker";
import { AccountBundleCapacity, type AccountBundleCapacityStatus } from "../../../src/components/partner/AccountBundleCapacity";

interface Tier {
  id: string; code?: string; isActive?: boolean;
  name: string; description: string | null; feePaise: number; termMonths: number; whiteLabel: boolean;
  basicPricePaise: number; fullPricePaise: number; freeAccounts: number; maxTrials: number; trialDays: number;
  includedFullAccounts?: number;
  referralPercent: number; referralMonths: number; volumeDiscounts: Array<{ minPaidCustomers: number; percent: number }>; conditions: string | null;
}
interface Quote { chargedPaise: number; discountPercent: number }
interface Status {
  tier: Tier | null;
  wallet: { balanceCredits: number; creditLimit: number; billingMode: string } | null;
  paidCustomers?: number; activeTrials?: number; trialsLeft?: number; freeAccountsUsed?: number; freeAccountsLeft?: number;
  renewalsDueIn30Days?: number; prices?: { BASIC: Quote; FULL: Quote };
  includedFullAccountsLeft?: number; accountBundles?: AccountBundleCapacityStatus; activationPolicy?: { enabled: boolean; graceDays: number };
  domainSleep?: { requiresLivePaidCustomer: boolean; livePaidCustomers: number; asleep: boolean; asleepSince: string | null; sleepsAt: string | null } | null;
  tierFee?: { feePaise: number; paidUntil: string | null; dueBy: string | null; overdue: boolean; canPay: boolean; nextPaidUntil: string | null; firstPaymentRequired?: boolean };
}
interface Referrals {
  eligible: boolean; code: string | null; link: string | null; referralPercent: number; referralMonths: number;
  customers: Array<{ id: string; name: string; status: string; referredAt: string | null; earningUntil: string | null; earning: boolean; commissionEarned: number }>;
}
interface Charge { id: string; kind: string; level: string; chargedPaise: number; listPricePaise: number; discountPercent: number; free: boolean; periodEnd: string; createdAt: string; customerTenantId: string; bundlePurchaseId?: string | null }

const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function PartnerPlanPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const [status, setStatus] = useState<Status | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [referrals, setReferrals] = useState<Referrals | null>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "error" | null>(null);
  const [chargesStatus, setChargesStatus] = useState<"loading" | "ready" | "error">("loading");

  const loadStatus = () =>
    api.get<Status>("/api/v1/partner/program").then(setStatus).catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load your partner plan."));

  async function loadCharges() {
    setChargesStatus("loading");
    try {
      setCharges(await api.get<Charge[]>("/api/v1/partner/account-charges"));
      setChargesStatus("ready");
    } catch {
      setChargesStatus("error");
    }
  }

  useEffect(() => {
    if (!user) return;
    void loadStatus();
    void loadCharges();
    api.get<Referrals>("/api/v1/partner/referrals").then(setReferrals).catch(() => setReferrals(null));
  }, [user]);

  async function payFee() {
    const tier = status?.tier;
    const fee = status?.tierFee;
    if (paying || !tier?.id || tier.isActive === false || !fee?.canPay) return;
    const quote = { tierId: tier.id, amountPaise: fee.feePaise, termMonths: tier.termMonths, paidUntil: fee.paidUntil };
    if (!window.confirm(`Pay ${rupees(quote.amountPaise)} from your partner wallet for ${tier.name} (${quote.termMonths} months)? Your tier will be paid until ${day(fee.nextPaidUntil)}.`)) return;
    setErr(null); setNotice(null); setPaying(true);
    try {
      const res = await api.post<{ paidUntil: string }>("/api/v1/partner/program/pay-tier-fee", quote);
      setNotice(`Tier fee paid. Next due ${day(res.paidUntil)}.`);
      await loadStatus();
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 409) await loadStatus();
      setErr(e instanceof ApiClientError ? e.message : "Unable to pay the tier fee.");
    } finally {
      setPaying(false);
    }
  }

  async function copyReferral(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
  }

  if (loading || !user) return <PortalLoading />;
  const tier = status?.tier;
  const firstPaymentRequired = status?.tierFee?.firstPaymentRequired === true;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Partner plan</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Your tier, account pricing and upcoming renewals.</p>
        </div>
        {tier?.whiteLabel && !firstPaymentRequired && <Link href="/partner/whitelabel" className="nx-button nx-button-secondary nx-header-action">White-label setup</Link>}
      </header>
      {status?.tier?.code === "RESELLER" && <div className="mb-6"><ManagedResellerAddress key={`${user.tenantId}:${user.id}`} /></div>}
      {err && <p role="alert" className="mb-4 rounded-md border border-red-500 bg-[var(--nx-surface)] p-3 text-sm text-[var(--nx-text)]">{err}</p>}
      {err && !status && (
        <button type="button" onClick={() => { setErr(null); void loadStatus(); }} className="nx-button nx-button-secondary nx-header-action">Retry loading plan</button>
      )}
      {!err && !status && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading partner plan…</p>}
      {notice && <p role="status" className="mb-4 rounded-md border border-emerald-500 bg-[var(--nx-surface)] p-3 text-sm text-[var(--nx-text)]">{notice}</p>}
      {status && !tier && (
        <p className="rounded-md border border-amber-500 bg-[var(--nx-surface)] p-4 text-sm text-[var(--nx-text)]">No partner tier is assigned yet. Customers you create are not charged per account until Nexadly assigns your tier.</p>
      )}
      {tier && status && (
        <div className="space-y-6">
          {status.tierFee && status.tierFee.feePaise > 0 && (
            <section aria-labelledby="tier-fee-heading" className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-[var(--nx-surface)] p-4 ${status.tierFee.overdue ? "border-red-500" : "border-[var(--nx-border)]"}`}>
              <div>
                <h2 id="tier-fee-heading" className="text-sm font-semibold text-[var(--nx-text)]">Tier fee · {rupees(status.tierFee.feePaise)} per {tier.termMonths} months</h2>
                <p className={`text-sm ${status.tierFee.overdue ? "font-medium text-[var(--nx-text)]" : "text-[var(--nx-muted)]"}`}>
                  {firstPaymentRequired
                    ? "Buy your first term to unlock branding, customer accounts and domain setup. Recharge your wallet, then pay once below."
                    : status.tierFee.overdue
                    ? "Overdue. Activating and renewing customers is paused until it's paid."
                    : status.tierFee.paidUntil
                      ? `Paid until ${day(status.tierFee.paidUntil)}.`
                      : `First payment due by ${day(status.tierFee.dueBy)}. After that, activating and renewing customers pauses until it's paid.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
              {status.tierFee.canPay && (
                <button type="button" disabled={paying || tier.isActive === false} onClick={() => void payFee()} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">
                  {paying ? "Paying…" : tier.whiteLabel ? `${status.tierFee.paidUntil ? "Renew plan" : "Buy now"} · ${rupees(status.tierFee.feePaise)} from wallet` : `Pay ${rupees(status.tierFee.feePaise)} from wallet`}
                </button>
              )}
              <Link href="/partner/wallet" className="text-sm font-semibold text-[var(--ag-green-strong)] underline">Recharge wallet</Link>
              </div>
            </section>
          )}
          {status.domainSleep?.requiresLivePaidCustomer && (status.domainSleep.asleep || status.domainSleep.sleepsAt) && (
            <section role="status" className={`rounded-lg border bg-[var(--nx-surface)] p-4 ${status.domainSleep.asleep ? "border-red-500" : "border-amber-500"}`}>
              <h2 className="text-sm font-semibold text-[var(--nx-text)]">
                {status.domainSleep.asleep ? "Your custom domain is paused" : `Your custom domain pauses on ${day(status.domainSleep.sleepsAt)}`}
              </h2>
              <p className="text-sm text-[var(--nx-text)]">
                {status.domainSleep.asleep
                  ? "Activate one paid customer to reopen branded sign-in and sign-ups."
                  : "Activate a paid customer before this date to keep your domain open."}
              </p>
              <Link href="/partner/customers" className="mt-2 inline-block text-sm font-semibold text-[var(--ag-green-strong)] underline">Manage customers</Link>
            </section>
          )}
          <section className="grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 md:col-span-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ag-green-strong)]">{tier.whiteLabel ? "White-label" : "Nexadly brand"}</p>
              <h2 className="text-xl font-semibold text-[var(--nx-text)]">{tier.name}</h2>
              {tier.description && <p className="text-sm text-[var(--nx-muted)]">{tier.description}</p>}
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-[var(--nx-muted)]">Tier fee</dt><dd className="font-medium">{tier.feePaise ? `${rupees(tier.feePaise)} per ${tier.termMonths} months` : "Free"}</dd></div>
                <div><dt className="text-[var(--nx-muted)]">Basic account (inbox + bulk)</dt><dd className="font-medium">{rupees(tier.basicPricePaise)} / year</dd></div>
                <div><dt className="text-[var(--nx-muted)]">Full account (everything + API)</dt><dd className="font-medium">{rupees(tier.fullPricePaise)} / year</dd></div>
                <div><dt className="text-[var(--nx-muted)]">Free basic accounts per term</dt><dd className="font-medium">{tier.freeAccounts}</dd></div>
                <div><dt className="text-[var(--nx-muted)]">Included full accounts per term</dt><dd className="font-medium">{tier.includedFullAccounts ?? 0} ({status.includedFullAccountsLeft ?? 0} remaining)</dd></div>
                {tier.referralPercent > 0 && <div><dt className="text-[var(--nx-muted)]">Referral share</dt><dd className="font-medium">{tier.referralPercent}% for {tier.referralMonths} months</dd></div>}
                {tier.volumeDiscounts.length > 0 && (
                  <div className="col-span-2"><dt className="text-[var(--nx-muted)]">Volume discounts</dt><dd className="font-medium">{tier.volumeDiscounts.map((d) => `${d.percent}% from ${d.minPaidCustomers} paid customers`).join(" · ")}</dd></div>
                )}
              </dl>
              <p className="mt-3 text-xs text-[var(--nx-muted)]">Larger plans such as Pro and Pro Plus have their own yearly cost. See them in <Link href="/partner/pricing" className="font-semibold text-[var(--ag-green-strong)] underline">Customer pricing</Link>.</p>
              {tier.conditions && <p className="mt-3 text-xs text-[var(--nx-muted)]">Conditions: {tier.conditions}</p>}
            </div>
            <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
              <p className="text-sm text-[var(--nx-muted)]">Partner wallet</p>
              <p className="text-2xl font-semibold text-[var(--nx-text)]">{rupees(status.wallet?.balanceCredits ?? 0)}</p>
              <p className="mt-1 text-xs text-[var(--nx-muted)]">Account prices are debited from this wallet when you activate or renew a customer.</p>
              <Link href="/partner/wallet" className="mt-2 inline-block text-sm font-semibold text-[var(--ag-green-strong)] underline">Wallet & recharge</Link>
            </div>
          </section>

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Paid customers", status.paidCustomers ?? 0],
              ["Trials running", `${status.activeTrials ?? 0} of ${tier.maxTrials}`],
              ["Free accounts left", `${status.freeAccountsLeft ?? 0} of ${tier.freeAccounts}`],
              ["Renewals due in 30 days", status.renewalsDueIn30Days ?? 0],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                <p className="text-xs text-[var(--nx-muted)]">{label}</p>
                <p className="text-xl font-semibold text-[var(--nx-text)]">{value}</p>
              </div>
            ))}
          </section>

          {!firstPaymentRequired && status.accountBundles && <AccountBundleCapacity value={status.accountBundles} onPurchased={loadStatus} />}
          {status.activationPolicy?.enabled && <p role="status" className="rounded-lg border border-amber-500 bg-[var(--nx-surface)] p-4 text-sm text-[var(--nx-text)]">New customer accounts must be activated within {status.activationPolicy.graceDays} days. An unpaid account pauses at its saved deadline; funded activation restores an automatic payment pause. Paid accounts and saved customer data are preserved.</p>}

          {status.prices && (
            <p className="text-sm text-[var(--nx-muted)]">
              Your next account costs {rupees(status.prices.BASIC.chargedPaise)} (basic) or {rupees(status.prices.FULL.chargedPaise)} (full) for a year
              {status.prices.FULL.discountPercent > 0 ? `, including your ${status.prices.FULL.discountPercent}% volume discount` : ""}.
              New customers start with a {status.activationPolicy?.enabled ? status.activationPolicy.graceDays : tier.trialDays}-day trial; activate them from <Link href="/partner/customers" className="font-semibold text-[var(--ag-green-strong)] underline">Customers</Link>.
            </p>
          )}

          {!firstPaymentRequired && <SignupPlanPicker trialDays={status.activationPolicy?.enabled ? status.activationPolicy.graceDays : tier.trialDays} />}

          {referrals?.eligible && referrals.link && (
            <section aria-labelledby="referrals-heading" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
              <h2 id="referrals-heading" className="text-base font-semibold text-[var(--nx-text)]">Your referral link</h2>
              <p className="text-sm text-[var(--nx-muted)]">
                Businesses that sign up through this link earn you {referrals.referralPercent}% of every recharge for {referrals.referralMonths} months. Commission shows under Commissions.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <code className="max-w-full break-all rounded-xl bg-[var(--nx-surface-raised)] px-2 py-1.5 text-sm text-[var(--nx-text)]">{referrals.link}</code>
                <button type="button" className="nx-workspace-button min-h-10 rounded-xl px-4"
                  onClick={() => void copyReferral(referrals.link!)}>
                  Copy link
                </button>
                <a className="nx-workspace-button min-h-10 rounded-xl px-4"
                  href={`https://wa.me/?text=${encodeURIComponent(`Try WhatsApp for your business: ${referrals.link}`)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
              </div>
              {copyStatus === "copied" && <p role="status" className="mt-2 text-sm text-[var(--ag-green-strong)]">Referral link copied.</p>}
              {copyStatus === "error" && <p role="alert" className="mt-2 text-sm text-[var(--nx-text)]">Clipboard access failed. Select the link to copy it.</p>}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="text-left text-xs text-[var(--nx-muted)]">
                    <tr><th className="py-1.5 pr-3">Business</th><th className="py-1.5 pr-3">Signed up</th><th className="py-1.5 pr-3">Earning until</th><th className="py-1.5">Earned</th></tr>
                  </thead>
                  <tbody>
                    {referrals.customers.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-[var(--nx-muted)]">No sign-ups through your link yet.</td></tr>}
                    {referrals.customers.map((c) => (
                      <tr key={c.id} className="border-t border-[var(--nx-border)]">
                        <td className="py-1.5 pr-3">{c.name}</td>
                        <td className="py-1.5 pr-3">{day(c.referredAt)}</td>
                        <td className={`py-1.5 pr-3 ${c.earning ? "" : "text-[var(--nx-muted)]"}`}>{c.earning ? day(c.earningUntil) : "Ended"}</td>
                        <td className="py-1.5">{rupees(c.commissionEarned)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section>
            <h2 className="mb-2 text-base font-semibold text-[var(--nx-text)]">Account charges</h2>
            <div className="overflow-x-auto rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]">
                  <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Level</th><th className="px-3 py-2">Charged</th><th className="px-3 py-2">Covers until</th></tr>
                </thead>
                <tbody>
                  {chargesStatus === "loading" && <tr><td colSpan={5} className="px-3 py-6 text-center text-[var(--nx-muted)]">Loading account charges…</td></tr>}
                  {chargesStatus === "error" && <tr><td colSpan={5} className="px-3 py-6 text-center text-[var(--nx-muted)]">
                    <p role="alert">Account charges could not load.</p>
                    <button type="button" className="mt-2 font-semibold text-[var(--ag-green-strong)] underline" onClick={() => void loadCharges()}>Retry loading charges</button>
                  </td></tr>}
                  {chargesStatus === "ready" && charges.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-[var(--nx-muted)]">No account charges yet.</td></tr>}
                  {charges.map((c) => (
                    <tr key={c.id} className="border-t border-[var(--nx-border)]">
                      <td className="px-3 py-2">{new Date(c.createdAt).toLocaleDateString("en-IN")}</td>
                      <td className="px-3 py-2">{c.kind === "ACTIVATION" ? "Activation" : c.kind === "RENEWAL" ? "Renewal" : "Upgrade"}</td>
                      <td className="px-3 py-2">{c.level === "BASIC" ? "Basic" : "Full"}</td>
                      <td className="px-3 py-2">{c.bundlePurchaseId ? "Prepaid bundle account" : c.free ? "Included account" : `${rupees(c.chargedPaise)}${c.discountPercent ? ` (${c.discountPercent}% off ${rupees(c.listPricePaise)})` : ""}`}</td>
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
