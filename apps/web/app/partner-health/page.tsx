"use client";

// Super Admin → Partner health: every partner's tier fee, customers, trials,
// domain countdown, email server and wallet in one table, with the partners
// that need a look first.

import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface Row {
  id: string; name: string; status: string;
  tier: { id: string; name: string; feePaise: number; maxTrials: number; requiresLivePaidCustomer: boolean } | null;
  fee: { feePaise: number; paidUntil: string | null; dueBy: string | null; overdue: boolean };
  livePaidCustomers: number; openTrials: number;
  domain: { liveDomains: number; asleep: boolean; asleepSince: string | null; sleepsAt: string | null };
  smtp: { state: "none" | "off" | "on"; failing: boolean; lastError: string | null };
  walletBalancePaise: number | null; referredCustomers: number; attention: string[];
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");

export default function PartnerHealthPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [onlyAttention, setOnlyAttention] = useState(true);
  const [query, setQuery] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.get<Row[]>("/api/v1/admin/partner-health"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load partner health.");
    }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? [])
      .filter((r) => !onlyAttention || r.attention.length > 0)
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => b.attention.length - a.attention.length || a.name.localeCompare(b.name));
  }, [rows, onlyAttention, query]);
  const needCount = rows?.filter((r) => r.attention.length > 0).length ?? 0;

  async function restartCountdown(r: Row) {
    if (!window.confirm(`${r.domain.asleep ? "Wake" : "Restart the countdown for"} ${r.name}'s custom domain? It gets 60 more days to find a paid customer.`)) return;
    setErr(null); setNotice(null); setBusy(r.id);
    try {
      const res = await api.post<{ sleepsAt: string }>(`/api/v1/admin/partner-health/${r.id}/domain-countdown`, {});
      setNotice(`${r.name}: domain open. It sleeps on ${day(res.sleepsAt)} if there is still no paid customer.`);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the domain.");
    } finally {
      setBusy(null);
    }
  }

  async function recordFee(r: Row, date: string) {
    if (!date || !window.confirm(`Mark ${r.name}'s tier fee as paid until ${date}? Use this for bank transfers or waivers.`)) return;
    setErr(null); setNotice(null); setBusy(r.id);
    try {
      await api.put(`/api/v1/admin/partner-tiers/partners/${r.id}/tier-fee`, { paidUntil: date });
      setNotice(`${r.name}: tier fee paid until ${date}.`);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to record the fee.");
    } finally {
      setBusy(null);
    }
  }

  if (loading || !user) return null;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">Partner health</h1>
        <p className="max-w-3xl text-sm text-slate-500">
          Tier fees, paid customers, trials, custom domains, email servers and wallets for every partner. Partners that need a look come first.
        </p>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" className="flex gap-2">
          <button role="tab" aria-selected={onlyAttention} type="button" onClick={() => setOnlyAttention(true)}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${onlyAttention ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
            Needs attention ({needCount})
          </button>
          <button role="tab" aria-selected={!onlyAttention} type="button" onClick={() => setOnlyAttention(false)}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${!onlyAttention ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
            All partners ({rows?.length ?? 0})
          </button>
        </div>
        <input type="search" aria-label="Search partners" placeholder="Search partners" value={query} onChange={(e) => setQuery(e.target.value)}
          className="w-full max-w-xs rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
      </div>

      {err && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {!rows ? <p className="text-sm text-slate-500">Loading…</p> : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {onlyAttention ? "No partner needs attention right now." : "No partners match."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[1080px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">Partner</th><th className="px-3 py-2">Tier and fee</th><th className="px-3 py-2">Customers</th>
                <th className="px-3 py-2">Custom domain</th><th className="px-3 py-2">Email server</th><th className="px-3 py-2">Wallet</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">
                    <a href={`/tenants/${r.id}`} className="font-semibold text-slate-900 underline-offset-2 hover:underline">{r.name}</a>
                    {r.status !== "ACTIVE" && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-700">{r.status}</span>}
                    {r.attention.length > 0 && (
                      <ul className="mt-1 space-y-0.5">
                        {r.attention.map((a) => <li key={a} className="text-xs font-medium text-amber-800">• {a}</li>)}
                      </ul>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <p>{r.tier?.name ?? <span className="text-slate-400">No tier</span>}</p>
                    {r.fee.feePaise > 0 && (
                      <p className={`text-xs ${r.fee.overdue ? "font-semibold text-red-700" : "text-slate-500"}`}>
                        {rupees(r.fee.feePaise)} · {r.fee.overdue ? "overdue" : r.fee.paidUntil ? `paid until ${day(r.fee.paidUntil)}` : `due by ${day(r.fee.dueBy)}`}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <p>{r.livePaidCustomers} paid</p>
                    <p className="text-xs text-slate-500">{r.openTrials}{r.tier ? ` of ${r.tier.maxTrials}` : ""} trials{r.referredCustomers ? ` · ${r.referredCustomers} referred` : ""}</p>
                  </td>
                  <td className="px-3 py-2">
                    {r.domain.asleep ? <p className="font-semibold text-red-700">Asleep since {day(r.domain.asleepSince)}</p>
                      : r.domain.sleepsAt ? <p>Sleeps {day(r.domain.sleepsAt)}</p>
                      : <p className="text-slate-500">{r.tier?.requiresLivePaidCustomer ? "Open" : "No rule"}</p>}
                    <p className="text-xs text-slate-500">{r.domain.liveDomains} live domain{r.domain.liveDomains === 1 ? "" : "s"}</p>
                  </td>
                  <td className="px-3 py-2">
                    {r.smtp.state === "none" ? <span className="text-slate-500">Platform email</span>
                      : <span className={r.smtp.failing ? "font-semibold text-red-700" : ""}>{r.smtp.state === "on" ? "Own server" : "Own server (off)"}</span>}
                    {r.smtp.failing && r.smtp.lastError && <p className="max-w-[220px] truncate text-xs text-red-700" title={r.smtp.lastError}>{r.smtp.lastError}</p>}
                  </td>
                  <td className={`px-3 py-2 ${r.walletBalancePaise !== null && r.walletBalancePaise <= 0 ? "font-semibold text-red-700" : ""}`}>
                    {r.walletBalancePaise === null ? <span className="text-slate-400">—</span> : rupees(r.walletBalancePaise)}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-col items-start gap-2">
                      {r.tier?.requiresLivePaidCustomer && (r.domain.asleep || r.domain.sleepsAt) && (
                        <button type="button" disabled={busy === r.id} onClick={() => void restartCountdown(r)}
                          className="rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 disabled:opacity-60">
                          {r.domain.asleep ? "Wake domain" : "Restart countdown"}
                        </button>
                      )}
                      {r.fee.feePaise > 0 && (
                        <label className="text-xs text-slate-600">Fee paid until
                          <input type="date" aria-label={`Tier fee paid until for ${r.name}`} disabled={busy === r.id}
                            defaultValue={r.fee.paidUntil?.slice(0, 10) ?? ""} key={r.fee.paidUntil ?? "none"}
                            onBlur={(e) => { if (e.target.value && e.target.value !== (r.fee.paidUntil?.slice(0, 10) ?? "")) void recordFee(r, e.target.value); }}
                            className="ml-1 rounded-md border border-slate-300 px-1.5 py-0.5 text-xs" />
                        </label>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}
