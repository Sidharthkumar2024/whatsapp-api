"use client";

// NexaFlow — SuperAdmin Partners overview ("Partners Wallet Management").
// Partner balances and org counts, with manual credits for finance operators.

import Link from "next/link";
import { ArrowUpRight, Building2, Download, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { partnersToCsv } from "../../src/lib/partnersCsv";

interface PartnerRow {
  id: string;
  name: string;
  type: string;
  walletBalance: number;
  totalOrgs: number;
}

const TYPE_LABELS: Record<string, string> = {
  RESELLER: "Reseller (A)",
  BRING_YOUR_OWN_META: "Own Meta/BSP (B)",
  HYBRID: "Hybrid (C)",
};

export default function PartnerOverviewPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const platformRole = user?.platformRole ?? "OWNER";
  const canAddCredits = user?.role === "SUPER_ADMIN" &&
    (platformRole === "OWNER" || platformRole === "FINANCE");
  const [rows, setRows] = useState<PartnerRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [creditTarget, setCreditTarget] = useState<PartnerRow | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [creditError, setCreditError] = useState<string | null>(null);
  const creditDialog = useRef<HTMLDialogElement>(null);

  const loadPartners = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    setErr(null);
    try {
      const result = await api.get<PartnerRow[]>("/api/v1/admin/partner-overview", { signal });
      if (!signal?.aborted) setRows(result);
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load partners.");
    } finally {
      if (!signal?.aborted) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void loadPartners(controller.signal);
    return () => controller.abort();
  }, [user, loadPartners]);

  useEffect(() => {
    if (creditTarget && !creditDialog.current?.open) creditDialog.current?.showModal();
  }, [creditTarget]);

  function closeCredit() {
    if (busy) return;
    creditDialog.current?.close();
    setCreditTarget(null);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  }, [rows, query]);

  const totals = useMemo(
    () => ({
      partners: rows.length,
      orgs: rows.reduce((s, r) => s + r.totalOrgs, 0),
      balance: rows.reduce((s, r) => s + r.walletBalance, 0),
    }),
    [rows],
  );

  async function submitCredit() {
    if (!canAddCredits || !creditTarget || busy) return;
    const n = Number(amount);
    if (!Number.isInteger(n) || n <= 0) {
      setCreditError("Enter a positive whole number of credits.");
      return;
    }
    if (!reason.trim()) {
      setCreditError("Enter a reason for the adjustment.");
      return;
    }
    setBusy(true);
    setNotice(null);
    setCreditError(null);
    try {
      const r = await api.post<{ balanceCredits: number }>(
        `/api/v1/admin/partner-overview/${creditTarget.id}/credit`,
        { amountCredits: n, reason: reason.trim() },
      );
      setRows((prev) => prev.map((row) => (row.id === creditTarget.id ? { ...row, walletBalance: r.balanceCredits } : row)));
      setNotice(`Added ${n.toLocaleString()} credits to ${creditTarget.name}.`);
      creditDialog.current?.close();
      setCreditTarget(null);
      setAmount("");
      setReason("");
    } catch (e) {
      setCreditError(e instanceof ApiClientError ? e.message : "Unable to add credits.");
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const csv = partnersToCsv(
      rows.map((r) => ({
        name: r.name,
        type: TYPE_LABELS[r.type] ?? r.type,
        walletBalance: r.walletBalance,
        totalOrgs: r.totalOrgs,
      })),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `partners-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Partners</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">Review partner workspaces, customer counts and wallet balances.</p>
          </div>
          <button type="button" onClick={exportCsv} disabled={rows.length === 0}
            className="nx-button nx-button-secondary min-h-11"><Download aria-hidden="true" className="size-4" /> Export CSV</button>
        </header>

        {err && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {!refreshing && !err && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { label: "Partner workspaces", value: totals.partners.toLocaleString() },
              { label: "Customer workspaces", value: totals.orgs.toLocaleString() },
              { label: "Wallet credits", value: totals.balance.toLocaleString() },
            ].map(({ label, value }) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <section aria-label="Partners directory" aria-busy={refreshing} className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <label className="relative block w-full flex-1 basis-52 sm:max-w-sm">
              <span className="sr-only">Search partners</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
                placeholder="Search partners" className="nx-input min-h-11 w-full pl-9" />
            </label>
            <button type="button" onClick={() => void loadPartners()} disabled={refreshing || busy}
              className="nx-button nx-button-secondary min-h-11"><RefreshCw aria-hidden="true" className="size-4" />{refreshing ? "Refreshing…" : "Refresh"}</button>
          </div>
          {filtered.length === 0 ? (
            <p role="status" className="p-8 text-center text-sm text-slate-600">{refreshing ? "Loading partners…" : err ? "Use Refresh to try again." : "No partners found."}</p>
          ) : (
            <table className="block w-full text-sm lg:table">
              <thead className="hidden bg-slate-50 text-left text-xs font-semibold text-slate-600 lg:table-header-group">
                <tr>
                  <th className="p-4">Partner</th>
                  <th className="px-4 py-3 text-right">Wallet credits</th>
                  <th className="px-4 py-3 text-right">Customers</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-slate-200 lg:table-row-group">
                {filtered.map((row) => (
                  <tr key={row.id} className="grid grid-cols-2 items-center gap-3 p-4 hover:bg-slate-50 lg:table-row lg:p-0">
                    <td className="col-span-2 min-w-0 lg:px-4 lg:py-3">
                      <div className="flex items-center gap-3">
                        <Building2 aria-hidden="true" className="size-5 shrink-0 text-emerald-700" />
                        <div className="min-w-0">
                          <p className="wrap-break-word font-semibold text-slate-950">{row.name}</p>
                          <p className="mt-1 text-xs text-slate-600">{TYPE_LABELS[row.type] ?? row.type}</p>
                        </div>
                      </div>
                    </td>
                    <td className="font-semibold tabular-nums text-slate-950 lg:px-4 lg:py-3 lg:text-right">
                      <span className="mb-1 block text-xs font-medium text-slate-500 lg:hidden">Wallet credits</span>
                      {row.walletBalance.toLocaleString()}
                    </td>
                    <td className="tabular-nums text-slate-700 lg:px-4 lg:py-3 lg:text-right">
                      <span className="mb-1 block text-xs font-medium text-slate-500 lg:hidden">Customers</span>
                      {row.totalOrgs.toLocaleString()}
                    </td>
                    <td className="col-span-2 lg:px-4 lg:py-3">
                      <div className="flex flex-wrap gap-2 lg:justify-end">
                        <Link href={`/tenants/${row.id}`} className="nx-button nx-button-secondary min-h-11">
                          Open partner <ArrowUpRight aria-hidden="true" className="size-4" />
                        </Link>
                        {canAddCredits && (
                          <button type="button" disabled={busy} onClick={() => { setCreditTarget(row); setAmount(""); setReason(""); setCreditError(null); }}
                            className="nx-button nx-button-secondary min-h-11">Add credits</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {canAddCredits && creditTarget && (
        <dialog ref={creditDialog} aria-labelledby="partner-credit-title"
          onCancel={(event) => { event.preventDefault(); closeCredit(); }}
          className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-950/50">
          <form className="space-y-4 p-5" onSubmit={(event) => { event.preventDefault(); void submitCredit(); }}>
            <div>
              <h2 id="partner-credit-title" className="text-lg font-semibold text-slate-950">Add partner wallet credits</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {creditTarget.name} has {creditTarget.walletBalance.toLocaleString()} credits.
              </p>
            </div>
            <label className="block text-sm font-medium text-slate-700">Credits to add
              <input required type="number" min={1} step={1} value={amount} disabled={busy}
                onChange={(event) => setAmount(event.target.value)} className="nx-input mt-1 min-h-11 w-full" />
            </label>
            <label className="block text-sm font-medium text-slate-700">Reason
              <input required value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)}
                className="nx-input mt-1 min-h-11 w-full" />
            </label>
            {creditError && <p role="alert" className="text-sm text-rose-700">{creditError}</p>}
            <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
              <button type="button" onClick={closeCredit} disabled={busy} className="nx-button nx-button-secondary min-h-11">Cancel</button>
              <button type="submit" disabled={busy} className="nx-button nx-button-primary min-h-11">{busy ? "Adding…" : "Add credits"}</button>
            </div>
          </form>
        </dialog>
      )}
    </DashboardShell>
  );
}
