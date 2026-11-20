"use client";

// Super Admin → Partner health: every partner's tier fee, customers, trials,
// domain countdown, email server and wallet in one table, with the partners
// that need a look first.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw } from "lucide-react";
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
const billingDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const day = (iso: string | null) => iso ? billingDate.format(new Date(iso)) : "—";
const paidThrough = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata" });

export default function PartnerHealthPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [onlyAttention, setOnlyAttention] = useState(true);
  const [query, setQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const loadInProgress = useRef(false);
  const actionInProgress = useRef(false);

  const load = useCallback(async () => {
    if (loadInProgress.current) return;
    loadInProgress.current = true;
    setRefreshing(true);
    try {
      setRows(await api.get<Row[]>("/api/v1/admin/partner-health"));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof ApiClientError ? e.message : "Unable to load partner health.");
    } finally {
      loadInProgress.current = false;
      setRefreshing(false);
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
  const role = user?.platformRole ?? "OWNER";
  const canManageDomains = role === "OWNER" || role === "OPERATIONS";
  const canRecordFee = role === "OWNER" || role === "FINANCE";

  async function restartCountdown(r: Row) {
    if (!canManageDomains || actionInProgress.current || loadInProgress.current) return;
    if (!window.confirm(`${r.domain.asleep ? "Wake" : "Restart the countdown for"} ${r.name}'s custom domain? It gets 60 more days to find a paid customer.`)) return;
    actionInProgress.current = true;
    setActionError(null);
    setNotice(null);
    setBusy(`domain:${r.id}`);
    try {
      const res = await api.post<{ sleepsAt: string }>(`/api/v1/admin/partner-health/${r.id}/domain-countdown`, {});
      setNotice(`${r.name}: domain open. It sleeps on ${day(res.sleepsAt)} if there is still no paid customer.`);
      await load();
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Unable to update the domain.");
    } finally {
      actionInProgress.current = false;
      setBusy(null);
    }
  }

  async function recordFee(r: Row, date: string) {
    if (!canRecordFee || actionInProgress.current || loadInProgress.current || !date) return;
    if (!window.confirm(`Mark ${r.name}'s tier fee as paid until ${date}? Use this for bank transfers or waivers.`)) return;
    actionInProgress.current = true;
    setActionError(null);
    setNotice(null);
    setBusy(`fee:${r.id}`);
    try {
      const result = await api.put<{ paidUntil: string }>(`/api/v1/admin/partner-tiers/partners/${r.id}/tier-fee`, { paidUntil: date });
      setRows((current) => current?.map((row) => row.id === r.id ? {
        ...row,
        fee: { ...row.fee, paidUntil: result.paidUntil, overdue: Date.parse(result.paidUntil) < Date.now() },
      } : row) ?? null);
      setNotice(`${r.name}: tier fee paid until ${date}.`);
      await load();
    } catch (e) {
      setActionError(e instanceof ApiClientError ? e.message : "Unable to record the fee.");
    } finally {
      actionInProgress.current = false;
      setBusy(null);
    }
  }

  if (loading || !user) return <p role="status" className="p-8 text-sm text-slate-600">Loading…</p>;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Partner health</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">Review tier fees, customers, trials, domains, email and wallet balances.</p>
        </div>
        <button type="button" className="nx-button nx-button-secondary min-h-11" disabled={refreshing || Boolean(busy)} onClick={() => void load()}>
          <RefreshCw aria-hidden="true" className="size-4" />{refreshing ? "Refreshing…" : "Refresh partner health"}
        </button>
      </header>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div role="group" aria-label="Filter partners by health" className="flex flex-wrap gap-2">
          <button aria-pressed={onlyAttention} type="button" onClick={() => setOnlyAttention(true)}
            className={`nx-button min-h-11 ${onlyAttention ? "nx-button-primary" : "nx-button-secondary"}`}>
            Needs attention{rows && ` (${needCount})`}
          </button>
          <button aria-pressed={!onlyAttention} type="button" onClick={() => setOnlyAttention(false)}
            className={`nx-button min-h-11 ${!onlyAttention ? "nx-button-primary" : "nx-button-secondary"}`}>
            All partners{rows && ` (${rows.length})`}
          </button>
        </div>
        <input type="search" aria-label="Search partners" placeholder="Search partners" value={query} onChange={(e) => setQuery(e.target.value)}
          className="nx-input min-h-11 w-full sm:max-w-xs" />
      </div>

      {loadError && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{loadError}{rows && " Showing the last loaded results."}</p>}
      {actionError && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}
      {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {!rows ? (!loadError && <p role="status" className="text-sm text-slate-500">Loading partner health…</p>) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {query.trim() ? "No partners match your search." : onlyAttention ? "No partner needs attention right now." : "No partners found."}
        </p>
      ) : (
        <div role="region" aria-label="Partner health results" aria-busy={refreshing} tabIndex={0} className="min-w-0 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="block w-full text-sm 2xl:table">
            <thead className="hidden bg-slate-50 text-left text-xs font-semibold text-slate-600 2xl:table-header-group">
              <tr>
                <th className="px-3 py-2">Partner</th><th className="px-3 py-2">Tier and fee</th><th className="px-3 py-2">Customers</th>
                <th className="px-3 py-2">Custom domain</th><th className="px-3 py-2">Email server</th><th className="px-3 py-2">Wallet</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-slate-200 2xl:table-row-group">
              {shown.map((r) => (
                <tr key={r.id} className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 2xl:table-row 2xl:align-top 2xl:p-0">
                  <td className="col-span-full min-w-0 2xl:px-4 2xl:py-3">
                    <p className="wrap-break-word font-semibold text-slate-950">{r.name}</p>
                    {r.status !== "ACTIVE" && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-700">{r.status}</span>}
                    {r.attention.length > 0 && (
                      <ul className="mt-1 space-y-0.5">
                        {r.attention.map((a) => <li key={a} className="text-xs font-medium text-amber-800">• {a}</li>)}
                      </ul>
                    )}
                  </td>
                  <td className="min-w-0 wrap-break-word 2xl:px-4 2xl:py-3">
                    <p className="mb-1 text-xs font-medium text-slate-500 2xl:hidden">Tier and fee</p>
                    <p>{r.tier?.name ?? <span className="text-slate-400">No tier</span>}</p>
                    {r.fee.feePaise > 0 && (
                      <p className={`text-xs ${r.fee.overdue ? "font-semibold text-red-700" : "text-slate-500"}`}>
                        {rupees(r.fee.feePaise)} · {r.fee.overdue ? "overdue" : r.fee.paidUntil ? `paid until ${day(r.fee.paidUntil)}` : `due by ${day(r.fee.dueBy)}`}
                      </p>
                    )}
                  </td>
                  <td className="min-w-0 wrap-break-word 2xl:px-4 2xl:py-3">
                    <p className="mb-1 text-xs font-medium text-slate-500 2xl:hidden">Customers</p>
                    <p>{r.livePaidCustomers} paid</p>
                    <p className="text-xs text-slate-500">{r.openTrials}{r.tier ? ` of ${r.tier.maxTrials}` : ""} trials{r.referredCustomers ? ` · ${r.referredCustomers} referred` : ""}</p>
                  </td>
                  <td className="min-w-0 wrap-break-word 2xl:px-4 2xl:py-3">
                    <p className="mb-1 text-xs font-medium text-slate-500 2xl:hidden">Custom domain</p>
                    {r.domain.asleep ? <p className="font-semibold text-red-700">Asleep since {day(r.domain.asleepSince)}</p>
                      : r.domain.sleepsAt ? <p>Sleeps {day(r.domain.sleepsAt)}</p>
                      : <p className="text-slate-500">{r.tier?.requiresLivePaidCustomer ? "Open" : "No rule"}</p>}
                    <p className="text-xs text-slate-500">{r.domain.liveDomains} live domain{r.domain.liveDomains === 1 ? "" : "s"}</p>
                  </td>
                  <td className="min-w-0 wrap-break-word 2xl:px-4 2xl:py-3">
                    <p className="mb-1 text-xs font-medium text-slate-500 2xl:hidden">Email server</p>
                    {r.smtp.state === "none" ? <span className="text-slate-500">Platform email</span>
                      : <span className={r.smtp.failing ? "font-semibold text-red-700" : ""}>{r.smtp.state === "on" ? "Own server" : "Own server (off)"}</span>}
                    {r.smtp.failing && r.smtp.lastError && <p className="max-w-[220px] truncate text-xs text-red-700" title={r.smtp.lastError}>{r.smtp.lastError}</p>}
                  </td>
                  <td className={`min-w-0 2xl:px-4 2xl:py-3 ${r.walletBalancePaise !== null && r.walletBalancePaise <= 0 ? "font-semibold text-red-700" : ""}`}>
                    <p className="mb-1 text-xs font-medium text-slate-500 2xl:hidden">Wallet</p>
                    {r.walletBalancePaise === null ? <span className="text-slate-400">—</span> : rupees(r.walletBalancePaise)}
                  </td>
                  <td className="col-span-full min-w-0 2xl:px-4 2xl:py-3">
                    <div className="flex flex-wrap items-end gap-2 2xl:flex-col 2xl:items-start">
                      <Link href={`/tenants/${r.id}`} className="nx-button nx-button-secondary min-h-11">
                        Open partner <ArrowUpRight aria-hidden="true" className="size-4" />
                      </Link>
                      {canManageDomains && r.tier?.requiresLivePaidCustomer && (r.domain.asleep || r.domain.sleepsAt) && (
                        <button type="button" disabled={Boolean(busy) || refreshing} onClick={() => void restartCountdown(r)}
                          className="nx-button nx-button-secondary min-h-11">
                          {busy === `domain:${r.id}` ? "Updating…" : r.domain.asleep ? "Wake domain" : "Restart countdown"}
                        </button>
                      )}
                      {canRecordFee && r.fee.feePaise > 0 && (
                        <FeeDateForm key={r.fee.paidUntil ?? "none"} partner={r} disabled={Boolean(busy) || refreshing} saving={busy === `fee:${r.id}`} onSave={(date) => recordFee(r, date)} />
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

function FeeDateForm({ partner, disabled, saving, onSave }: {
  partner: Row;
  disabled: boolean;
  saving: boolean;
  onSave: (date: string) => Promise<void>;
}) {
  const currentDate = partner.fee.paidUntil ? paidThrough.format(new Date(partner.fee.paidUntil)) : "";
  const [date, setDate] = useState(currentDate);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !date || date === currentDate) return;
    await onSave(date);
  }

  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void submit(event)}>
      <label className="text-xs text-slate-600">
        Fee paid until (India)
        <input type="date" required aria-label={`Tier fee paid until for ${partner.name}`} disabled={disabled}
          value={date} onChange={(event) => setDate(event.target.value)} className="nx-input mt-1 block min-h-11" />
      </label>
      <button type="submit" disabled={disabled || !date || date === currentDate}
        className="nx-button nx-button-secondary min-h-11">
        {saving ? "Saving…" : "Save fee date"}
      </button>
    </form>
  );
}
