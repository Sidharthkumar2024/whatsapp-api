"use client";

// Super Admin → Partner tiers: edit the partner programme prices and rules,
// assign a tier to each partner, and set each plan's partner level.

import { useCallback, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { canManagePlatformFinance, canRevealPlatformSecrets, platformActorUiKey } from "../../src/lib/platformNavigation";
import { AccountBundleEditor, type AccountBundleOffer } from "../../src/components/partner/AccountBundleEditor";
import { plainWords } from "../../src/lib/utils";

interface Tier {
  id: string; code: string; name: string; description: string | null; feePaise: number; termMonths: number; whiteLabel: boolean;
  basicPricePaise: number; fullPricePaise: number; freeAccounts: number; maxTrials: number; trialDays: number;
  includedFullAccounts: number; accountBundlesEnabled: boolean; unpaidActivationEnabled: boolean; activationGraceDays: number; accountBundles: AccountBundleOffer[];
  referralPercent: number; referralMonths: number; volumeDiscounts: Array<{ minPaidCustomers: number; percent: number }>;
  conditions: string | null; isActive: boolean; _count: { partners: number };
}
interface Partner { id: string; name: string; status: string; partnerTierId: string | null; partnerTierSince: string | null; partnerTierPaidUntil: string | null }
interface PlanRow { id: string; name: string; displayName: string; billingCycle?: string; partnerLevel: string | null; partnerYearlyPricePaise?: number | null }
interface Data { tiers: Tier[]; partners: Partner[]; plans: PlanRow[] }

const input = "w-full rounded-md border border-slate-300 px-2 py-1 text-sm";
const toRupees = (paise: number) => String(paise / 100);
const toPaise = (rupees: string) => Math.max(0, Math.round(Number(rupees || 0) * 100));

type PageAuth = ReturnType<typeof useAuth> & { user: NonNullable<ReturnType<typeof useAuth>["user"]> };
export default function PartnerTiersPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <PortalLoading />;
  return <PartnerTiersWorkspace key={platformActorUiKey(auth.user)} auth={{ ...auth, user: auth.user }} />;
}
function PartnerTiersWorkspace({ auth }: { auth: PageAuth }) {
  const { user, signOut } = auth;
  const { isCurrent, invalidated } = useScopedUiSession();
  const [readReady, setReadReady] = useState(false);
  const canManage = canRevealPlatformSecrets(user.platformRole) && readReady && !invalidated;
  const canManageFee = canManagePlatformFinance(user.platformRole) && readReady && !invalidated;

  const [data, setData] = useState<Data | null>(null);
  const [edit, setEdit] = useState<Record<string, Tier>>({});
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isCurrent()) return; setReadReady(false);
    try {
      const d = await api.get<Data>("/api/v1/admin/partner-tiers");
      if (!isCurrent()) return; setReadReady(true);
      setData(d);
      setEdit(Object.fromEntries(d.tiers.map((t) => [t.id, t])));
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load partner tiers.");
    }
  }, [isCurrent]);

  useEffect(() => { void load(); }, [load]);

  const patch = (id: string, change: Partial<Tier>) => setEdit((all) => ({ ...all, [id]: { ...all[id], ...change } }));

  async function saveTier(id: string) {
    if (!canManage || !isCurrent()) return;
    const t = edit[id];
    setErr(null);
    try {
      await api.patch(`/api/v1/admin/partner-tiers/tiers/${id}`, {
        name: t.name, description: t.description, feePaise: t.feePaise, termMonths: t.termMonths, whiteLabel: t.whiteLabel,
        basicPricePaise: t.basicPricePaise, fullPricePaise: t.fullPricePaise, freeAccounts: t.freeAccounts, maxTrials: t.maxTrials,
        includedFullAccounts: t.includedFullAccounts, accountBundlesEnabled: t.accountBundlesEnabled,
        unpaidActivationEnabled: t.unpaidActivationEnabled, activationGraceDays: t.activationGraceDays,
        trialDays: t.trialDays, referralPercent: t.referralPercent, referralMonths: t.referralMonths,
        volumeDiscounts: t.volumeDiscounts, conditions: t.conditions, isActive: t.isActive,
      });
      if (!isCurrent()) return;
      setNotice(`${t.name} saved.`);
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the tier.");
    }
  }

  async function assign(partnerId: string, tierId: string) {
    if (!canManage || !isCurrent()) return;
    setErr(null);
    try {
      await api.put(`/api/v1/admin/partner-tiers/partners/${partnerId}/tier`, { tierId: tierId || null });
      if (!isCurrent()) return;
      setNotice("Partner tier updated.");
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to assign the tier.");
    }
  }

  async function setFeePaidUntil(partner: Partner, value: string) {
    if (!canManageFee || !isCurrent()) return;
    const label = value ? `paid until ${value}` : "not paid";
    if (!window.confirm(`Mark ${partner.name}'s tier fee as ${label}? Use this for bank transfers or waivers.`)) return;
    setErr(null);
    try {
      await api.put(`/api/v1/admin/partner-tiers/partners/${partner.id}/tier-fee`, { paidUntil: value || null });
      if (!isCurrent()) return;
      setNotice(`${partner.name}: tier fee ${label}.`);
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the tier fee.");
    }
  }

  async function savePlan(planId: string, change: { partnerLevel: string } | { partnerYearlyPricePaise: number | null }) {
    if (!canManage || !isCurrent()) return;
    setErr(null);
    try {
      await api.put(`/api/v1/admin/partner-tiers/plans/${planId}/partner-level`, change);
      if (!isCurrent()) return;
      setNotice("Plan updated.");
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the plan.");
    }
  }


  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Partner tiers</h1>
        <p className="max-w-3xl text-sm text-slate-500">
          What partners pay for their tier and for each customer account they sell. Account prices are debited from the partner wallet when they activate or renew a customer. Prices are in rupees, before GST.
        </p>
      </header>
      {!canRevealPlatformSecrets(user.platformRole) && <p role="status" className="mb-4 text-sm text-slate-500">Tier, bundle, assignment and plan-level changes require Owner access. Tier fee dates require Owner or Finance access.</p>}
      <button type="button" className="mb-4 nx-workspace-button min-h-10 rounded-xl px-4" onClick={() => void load()}>Refresh tiers</button>
      {err && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {!data ? <p className="text-sm text-slate-500">Loading…</p> : (
        <div className="space-y-8">
          <section className="space-y-3">
            {data.tiers.map((tier) => {
              const t = edit[tier.id] ?? tier;
              const num = (key: keyof Tier) => (e: React.ChangeEvent<HTMLInputElement>) => patch(tier.id, { [key]: Number(e.target.value) } as Partial<Tier>);
              return (
                <div key={tier.id} className="rounded-xl border border-slate-200 bg-white p-4"><fieldset disabled={!canManage} className="min-w-0">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <input aria-label={`${tier.code} name`} value={t.name} onChange={(e) => patch(tier.id, { name: e.target.value })} className="rounded-md border border-slate-300 px-2 py-1 text-base font-semibold" />
                      <span className="text-xs text-slate-500">{tier.code} · {tier._count.partners} partner(s)</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <label className="flex items-center gap-1"><input type="checkbox" checked={t.whiteLabel} onChange={(e) => patch(tier.id, { whiteLabel: e.target.checked })} /> White-label</label>
                      <label className="flex items-center gap-1"><input type="checkbox" checked={t.isActive} onChange={(e) => patch(tier.id, { isActive: e.target.checked })} /> Active</label>
                      <button type="button" onClick={() => void saveTier(tier.id)} className="nx-workspace-button nx-workspace-button-primary min-h-8 rounded-lg px-3 text-xs">Save</button>
                    </div>
                  </div>
                  <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-3 lg:grid-cols-6">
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
                    <label className="sm:col-span-3">Volume discounts (paid customers:percent, comma-separated)
                      <input value={t.volumeDiscounts.map((d) => `${d.minPaidCustomers}:${d.percent}`).join(", ")}
                        onChange={(e) => patch(tier.id, { volumeDiscounts: e.target.value.split(",").map((x) => x.split(":").map((n) => Number(n.trim()))).filter(([a, b]) => a > 0 && b > 0).map(([minPaidCustomers, percent]) => ({ minPaidCustomers, percent })) })}
                        placeholder="50:10, 100:20" className={input} />
                    </label>
                    <label className="sm:col-span-3 lg:col-span-6">Conditions shown to partners
                      <input value={t.conditions ?? ""} onChange={(e) => patch(tier.id, { conditions: e.target.value || null })} className={input} />
                    </label>
                  </div>
                  <div className="mt-4 space-y-2 text-sm text-slate-700">
                    <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={t.accountBundlesEnabled} onChange={e => patch(tier.id, { accountBundlesEnabled: e.target.checked })} /><span>Enable prepaid account bundle purchases for this tier</span></label>
                    <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={t.unpaidActivationEnabled} onChange={e => patch(tier.id, { unpaidActivationEnabled: e.target.checked })} /><span>Suspend newly created unpaid customer accounts after the saved grace period. Paid customers and existing accounts without a deadline keep their access; customer data is retained.</span></label>
                    <p className="text-xs text-slate-500">Both controls are off until enabled and saved. The grace period replaces trial days for newly enrolled customers. Disabling the policy stops future automatic suspensions.</p>
                  </div>
                  <AccountBundleEditor tierId={tier.id} offers={tier.accountBundles ?? []} onSaved={load} />
                </fieldset>
                </div>
              );
            })}
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold">Partners</h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-3 py-2">Partner</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Tier</th><th className="px-3 py-2">Since</th><th className="px-3 py-2">Tier fee paid until</th></tr></thead>
                <tbody>
                  {data.partners.map((p) => (
                    <tr key={p.id} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{p.name}</td>
                      <td className="px-3 py-2">{plainWords(p.status)}</td>
                      <td className="px-3 py-2">
                        <select disabled={!canManage} aria-label={`Tier for ${p.name}`} value={p.partnerTierId ?? ""} onChange={(e) => void assign(p.id, e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                          <option value="">No tier (accounts not charged)</option>
                          {data.tiers.filter((t) => t.isActive || t.id === p.partnerTierId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-2">{p.partnerTierSince ? new Date(p.partnerTierSince).toLocaleDateString("en-IN") : "—"}</td>
                      <td className="px-3 py-2">
                        {(data.tiers.find((t) => t.id === p.partnerTierId)?.feePaise ?? 0) > 0 ? (
                          <input disabled={!canManageFee} type="date" aria-label={`Tier fee paid until for ${p.name}`} defaultValue={p.partnerTierPaidUntil?.slice(0, 10) ?? ""}
                            key={p.partnerTierPaidUntil ?? "none"}
                            onBlur={(e) => { if (e.target.value !== (p.partnerTierPaidUntil?.slice(0, 10) ?? "")) void setFeePaidUntil(p, e.target.value); }}
                            className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
                        ) : <span className="text-slate-400">No fee</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-1 text-lg font-semibold">Plan levels</h2>
            <p className="mb-2 text-sm text-slate-500">Which account price applies when a partner sells each plan. Plans without a level are charged as Full. Give a larger plan its own yearly price to charge more than the tier&apos;s account price; included and prepaid accounts then don&apos;t cover it.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[...data.plans].sort((a, b) => a.displayName.localeCompare(b.displayName)).map((plan) => (
                <div key={plan.id} className="space-y-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2"><span>{plan.displayName || plan.name}{plan.billingCycle ? <span className="text-slate-500"> · {plan.billingCycle}</span> : null}</span>
                  <select disabled={!canManage} aria-label={`Partner level for ${plan.name}`} value={plan.partnerLevel ?? "FULL"} onChange={(e) => void savePlan(plan.id, { partnerLevel: e.target.value })} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                    <option value="BASIC">Basic (inbox + bulk)</option>
                    <option value="FULL">Full (everything + API)</option>
                  </select></div>
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-600">Own yearly price (₹)
                    <input type="number" min={1} disabled={!canManage} placeholder="Tier price" aria-label={`Partner yearly price for ${plan.displayName || plan.name} ${plan.billingCycle ?? ""}`.trim()}
                      key={plan.partnerYearlyPricePaise ?? "none"} defaultValue={plan.partnerYearlyPricePaise ? toRupees(plan.partnerYearlyPricePaise) : ""}
                      onBlur={(e) => { const next = Number(e.target.value) > 0 ? toPaise(e.target.value) : null; if (next !== (plan.partnerYearlyPricePaise ?? null)) void savePlan(plan.id, { partnerYearlyPricePaise: next }); }}
                      className="w-28 rounded-md border border-slate-300 px-2 py-1 text-sm" /></label>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </DashboardShell>
  );
}
