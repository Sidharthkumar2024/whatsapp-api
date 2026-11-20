"use client";

// Super Admin → Partner tiers: edit the partner programme prices and rules,
// assign a tier to each partner, and set each plan's partner level.

import Link from "next/link";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { AccountBundleEditor, type AccountBundleOffer } from "../../src/components/partner/AccountBundleEditor";

interface Tier {
  id: string; code: string; name: string; description: string | null; feePaise: number; termMonths: number; whiteLabel: boolean;
  basicPricePaise: number; fullPricePaise: number; freeAccounts: number; maxTrials: number; trialDays: number;
  includedFullAccounts: number; accountBundlesEnabled: boolean; unpaidActivationEnabled: boolean; activationGraceDays: number; accountBundles: AccountBundleOffer[];
  referralPercent: number; referralMonths: number; volumeDiscounts: Array<{ minPaidCustomers: number; percent: number }>;
  conditions: string | null; isActive: boolean; _count: { partners: number };
}
interface Partner { id: string; name: string; status: string; partnerTierId: string | null; partnerTierSince: string | null; partnerTierPaidUntil: string | null }
interface PlanRow { id: string; name: string; displayName: string; partnerLevel: string | null }
interface Data { tiers: Tier[]; partners: Partner[]; plans: PlanRow[] }

const input = "nx-input mt-1 min-h-11 w-full min-w-0 text-sm";
const toRupees = (paise: number) => String(paise / 100);
const toPaise = (rupees: string) => Math.max(0, Math.round(Number(rupees || 0) * 100));

export default function PartnerTiersPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Record<string, Tier>>({});
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const role = user?.platformRole ?? "OWNER";
  const canEditCatalog = role === "OWNER";
  const canRecordFee = role === "OWNER" || role === "FINANCE";

  const load = useCallback(async () => {
    setRefreshing(true);
    setErr(null);
    try {
      const d = await api.get<Data>("/api/v1/admin/partner-tiers");
      setData(d);
      setEdit(Object.fromEntries(d.tiers.map((t) => [t.id, t])));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load partner tiers.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { if (user) void load(); }, [user, load]);

  const patch = (id: string, change: Partial<Tier>) => setEdit((all) => ({ ...all, [id]: { ...all[id], ...change } }));

  async function saveTier(id: string) {
    if (!canEditCatalog || busy || refreshing) return;
    const t = edit[id];
    setBusy(id);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/admin/partner-tiers/tiers/${id}`, {
        name: t.name, description: t.description, feePaise: t.feePaise, termMonths: t.termMonths, whiteLabel: t.whiteLabel,
        basicPricePaise: t.basicPricePaise, fullPricePaise: t.fullPricePaise, freeAccounts: t.freeAccounts, maxTrials: t.maxTrials,
        includedFullAccounts: t.includedFullAccounts, accountBundlesEnabled: t.accountBundlesEnabled,
        unpaidActivationEnabled: t.unpaidActivationEnabled, activationGraceDays: t.activationGraceDays,
        trialDays: t.trialDays, referralPercent: t.referralPercent, referralMonths: t.referralMonths,
        volumeDiscounts: t.volumeDiscounts, conditions: t.conditions, isActive: t.isActive,
      });
      setNotice(`${t.name} saved.`);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the tier.");
    } finally {
      setBusy(null);
    }
  }

  async function assign(partnerId: string, tierId: string) {
    if (!canEditCatalog || busy || refreshing) return;
    setBusy(partnerId);
    setErr(null);
    setNotice(null);
    try {
      await api.put(`/api/v1/admin/partner-tiers/partners/${partnerId}/tier`, { tierId: tierId || null });
      setNotice("Partner tier updated.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to assign the tier.");
    } finally {
      setBusy(null);
    }
  }

  async function setFeePaidUntil(partner: Partner, value: string) {
    if (!canRecordFee || busy || refreshing) return;
    const label = value ? `paid until ${value}` : "not paid";
    if (!window.confirm(`Mark ${partner.name}'s tier fee as ${label}? Use this for bank transfers or waivers.`)) return;
    setBusy(partner.id);
    setErr(null);
    setNotice(null);
    try {
      await api.put(`/api/v1/admin/partner-tiers/partners/${partner.id}/tier-fee`, { paidUntil: value || null });
      setNotice(`${partner.name}: tier fee ${label}.`);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the tier fee.");
    } finally {
      setBusy(null);
    }
  }

  async function setLevel(planId: string, partnerLevel: string) {
    if (!canEditCatalog || busy || refreshing) return;
    setBusy(planId);
    setErr(null);
    setNotice(null);
    try {
      await api.put(`/api/v1/admin/partner-tiers/plans/${planId}/partner-level`, { partnerLevel });
      setNotice("Plan level updated.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the plan.");
    } finally {
      setBusy(null);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Partner tiers</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Manage tier fees, customer account prices and plan levels. Prices are in rupees before GST.
          </p>
        </div>
        <button type="button" disabled={refreshing || Boolean(busy)} onClick={() => void load()}
          className="nx-button nx-button-secondary min-h-11">
          <RefreshCw aria-hidden="true" className="size-4" /> {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>
      {err && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {!data ? (refreshing && <p role="status" className="text-sm text-slate-600">Loading partner tiers…</p>) : (
        <div className="space-y-8">
          <section className="space-y-4" aria-label="Tier catalogue">
            <h2 className="text-lg font-semibold text-slate-950">Tier catalogue</h2>
            {data.tiers.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">No partner tiers found.</p>}
            {data.tiers.map((tier) => {
              const t = edit[tier.id] ?? tier;
              const num = (key: keyof Tier) => (e: React.ChangeEvent<HTMLInputElement>) => patch(tier.id, { [key]: Number(e.target.value) } as Partial<Tier>);
              return (
                <details key={tier.id} className="group rounded-xl border border-slate-200 bg-white shadow-sm">
                  <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden sm:p-5">
                    <span className="min-w-0">
                      <span className="block wrap-break-word font-semibold text-slate-950">{tier.name}</span>
                      <span className="mt-1 block text-sm text-slate-600">
                        {tier._count.partners} partner{tier._count.partners === 1 ? "" : "s"} · ₹{(tier.feePaise / 100).toLocaleString("en-IN")} / {tier.termMonths} months
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      {tier.whiteLabel && <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800">White-label</span>}
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tier.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                        {tier.isActive ? "Active" : "Inactive"}
                      </span>
                      <ChevronDown aria-hidden="true" className="size-5 text-slate-500 group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="border-t border-slate-200 p-4 sm:p-5">
                    <fieldset disabled={!canEditCatalog || Boolean(busy) || refreshing} className="min-w-0">
                      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                        <label className="block w-full min-w-0 text-sm font-medium text-slate-700 sm:max-w-xs">
                          Tier name
                          <input aria-label={`${tier.code} name`} value={t.name} onChange={(e) => patch(tier.id, { name: e.target.value })} className={input} />
                        </label>
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          <label className="flex items-center gap-1"><input type="checkbox" checked={t.whiteLabel} onChange={(e) => patch(tier.id, { whiteLabel: e.target.checked })} /> White-label</label>
                          <label className="flex items-center gap-1"><input type="checkbox" checked={t.isActive} onChange={(e) => patch(tier.id, { isActive: e.target.checked })} /> Active</label>
                          {canEditCatalog && <button type="button" onClick={() => void saveTier(tier.id)} className="nx-button nx-button-primary min-h-11">{busy === tier.id ? "Saving…" : "Save tier"}</button>}
                        </div>
                      </div>
                      <div className="grid gap-4 text-sm text-slate-700 sm:grid-cols-2 xl:grid-cols-3">
                        <label>Tier fee (₹)<input type="number" min={0} value={toRupees(t.feePaise)} onChange={(e) => patch(tier.id, { feePaise: toPaise(e.target.value) })} className={input} /></label>
                        <label>Term (months)<input type="number" min={1} value={t.termMonths} onChange={num("termMonths")} className={input} /></label>
                        <label>Basic account / year (₹)<input type="number" min={0} value={toRupees(t.basicPricePaise)} onChange={(e) => patch(tier.id, { basicPricePaise: toPaise(e.target.value) })} className={input} /></label>
                        <label>Full account / year (₹)<input type="number" min={0} value={toRupees(t.fullPricePaise)} onChange={(e) => patch(tier.id, { fullPricePaise: toPaise(e.target.value) })} className={input} /></label>
                        <label>Free basic accounts<input type="number" min={0} value={t.freeAccounts} onChange={num("freeAccounts")} className={input} /></label>
                        <label>Included full accounts<input type="number" min={0} max={1000} value={t.includedFullAccounts} onChange={num("includedFullAccounts")} className={input} /></label>
                        <label>Trials at a time<input type="number" min={0} value={t.maxTrials} onChange={num("maxTrials")} className={input} /></label>
                        <label>Trial days<input type="number" min={1} value={t.trialDays} onChange={num("trialDays")} className={input} /></label>
                        <label>Unpaid activation grace days<input type="number" min={1} max={60} value={t.activationGraceDays} onChange={num("activationGraceDays")} className={input} /></label>
                        <label>Referral share (%)<input type="number" min={0} max={90} value={t.referralPercent} onChange={num("referralPercent")} className={input} /></label>
                        <label>Referral months<input type="number" min={1} value={t.referralMonths} onChange={num("referralMonths")} className={input} /></label>
                        <label className="col-span-full">Volume discounts (paid customers:percent, comma-separated)
                          <input value={t.volumeDiscounts.map((d) => `${d.minPaidCustomers}:${d.percent}`).join(", ")}
                            onChange={(e) => patch(tier.id, { volumeDiscounts: e.target.value.split(",").map((x) => x.split(":").map((n) => Number(n.trim()))).filter(([a, b]) => a > 0 && b > 0).map(([minPaidCustomers, percent]) => ({ minPaidCustomers, percent })) })}
                            placeholder="50:10, 100:20" className={input} />
                        </label>
                        <label className="col-span-full">Conditions shown to partners
                          <input value={t.conditions ?? ""} onChange={(e) => patch(tier.id, { conditions: e.target.value || null })} className={input} />
                        </label>
                      </div>
                      <div className="mt-5 space-y-3 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
                        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={t.accountBundlesEnabled} onChange={e => patch(tier.id, { accountBundlesEnabled: e.target.checked })} /><span>Enable prepaid account bundle purchases for this tier</span></label>
                        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={t.unpaidActivationEnabled} onChange={e => patch(tier.id, { unpaidActivationEnabled: e.target.checked })} /><span>Suspend newly created unpaid customer accounts after the saved grace period. Paid customers and existing accounts without a deadline keep their access; customer data is retained.</span></label>
                        <p className="text-xs text-slate-500">Both controls are off until enabled and saved. The grace period replaces trial days for newly enrolled customers. Disabling the policy stops future automatic suspensions.</p>
                      </div>
                    </fieldset>
                    {canEditCatalog ? <AccountBundleEditor tierId={tier.id} offers={tier.accountBundles ?? []} onSaved={load} /> : (
                      <p className="mt-4 border-t border-slate-200 pt-3 text-sm text-slate-600">
                        {tier.accountBundles.length} prepaid bundle offer{tier.accountBundles.length === 1 ? "" : "s"}
                      </p>
                    )}
                  </div>
                </details>
              );
            })}
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold text-slate-950">Partner assignments</h2>
            <div role="region" aria-label="Partner tier assignments" className="min-w-0 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="block w-full text-sm xl:table">
                <thead className="hidden bg-slate-50 text-left text-xs font-semibold text-slate-600 xl:table-header-group"><tr><th className="px-3 py-2">Partner</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Tier</th><th className="px-3 py-2">Since</th><th className="px-3 py-2">Tier fee paid until</th></tr></thead>
                <tbody className="block divide-y divide-slate-200 xl:table-row-group">
                  {data.partners.map((p) => (
                    <tr key={p.id} className="grid grid-cols-2 gap-3 p-4 xl:table-row xl:p-0">
                      <td className="col-span-full min-w-0 wrap-break-word font-semibold text-slate-950 xl:px-4 xl:py-3">
                        <Link href={`/tenants/${p.id}`} className="hover:underline">{p.name}</Link>
                      </td>
                      <td className="xl:px-4 xl:py-3">
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${p.status === "ACTIVE" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                          {p.status === "ACTIVE" ? "Active" : p.status.toLowerCase().replaceAll("_", " ")}
                        </span>
                      </td>
                      <td className="col-span-full min-w-0 xl:px-4 xl:py-3">
                        <span className="block text-xs font-medium text-slate-600 xl:hidden">Partner tier</span>
                        <select aria-label={`Tier for ${p.name}`} value={p.partnerTierId ?? ""} disabled={!canEditCatalog || Boolean(busy) || refreshing}
                          onChange={(e) => void assign(p.id, e.target.value)} className={input}>
                          <option value="">No tier (accounts not charged)</option>
                          {data.tiers.filter((t) => t.isActive || t.id === p.partnerTierId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </td>
                      <td className="xl:whitespace-nowrap xl:px-4 xl:py-3">
                        <span className="block text-xs font-medium text-slate-600 xl:hidden">Assigned since</span>
                        {p.partnerTierSince ? new Date(p.partnerTierSince).toLocaleDateString("en-IN") : "—"}
                      </td>
                      <td className="col-span-full min-w-0 xl:px-4 xl:py-3">
                        {(data.tiers.find((t) => t.id === p.partnerTierId)?.feePaise ?? 0) > 0 ? (
                          canRecordFee ? <FeeDateEditor key={p.partnerTierPaidUntil ?? "unpaid"} partner={p}
                            disabled={Boolean(busy) || refreshing} saving={busy === p.id} onSave={(value) => setFeePaidUntil(p, value)} /> :
                            <span>{p.partnerTierPaidUntil ? new Date(p.partnerTierPaidUntil).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "Unpaid"}</span>
                        ) : <span className="text-slate-500">No tier fee</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-1 text-lg font-semibold">Plan levels</h2>
            <p className="mb-2 text-sm text-slate-500">Which account price applies when a partner sells each plan. Plans without a level are charged as Full.</p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {data.plans.map((plan) => (
                <label key={plan.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium shadow-sm">
                  <span>{plan.displayName || plan.name}</span>
                  <select aria-label={`Partner level for ${plan.name}`} value={plan.partnerLevel ?? "FULL"} disabled={!canEditCatalog || Boolean(busy) || refreshing}
                    onChange={(e) => void setLevel(plan.id, e.target.value)} className={input}>
                    <option value="BASIC">Basic (inbox + bulk)</option>
                    <option value="FULL">Full (everything + API)</option>
                  </select>
                </label>
              ))}
            </div>
          </section>
        </div>
      )}
    </DashboardShell>
  );
}


function FeeDateEditor({ partner, disabled, saving, onSave }: {
  partner: Partner;
  disabled: boolean;
  saving: boolean;
  onSave: (value: string) => Promise<void>;
}) {
  const current = partner.partnerTierPaidUntil?.slice(0, 10) ?? "";
  const [date, setDate] = useState(current);
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (!disabled && date !== current) void onSave(date); }}
      className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 text-sm font-medium text-slate-700">
        Fee paid until
        <input type="date" aria-label={`Tier fee paid until for ${partner.name}`} value={date} disabled={disabled}
          onChange={(event) => setDate(event.target.value)} className={input} />
      </label>
      <button type="submit" disabled={disabled || date === current} className="nx-button nx-button-secondary min-h-11">
        {saving ? "Saving…" : "Save fee date"}
      </button>
    </form>
  );
}
