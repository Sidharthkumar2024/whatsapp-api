"use client";

// Effective catalogs use Plan, PartnerTier and tenant-owned PartnerRetailPrice.
// Preserve the older planning matrix without presenting it as live pricing.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { canManagePlatformFinance, platformActorUiKey } from "../../src/lib/platformNavigation";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { api, ApiClientError } from "../../src/lib/api";

type Scope = "PARTNER" | "SELF";

interface PricingRowApi {
  planName: string;
  sortOrder: number;
  monthlyPaisa: number;
  quarterlyPaisa: number;
  yearlyPaisa: number;
  addLocationMonthlyPaisa: number;
  addLocationQuarterlyPaisa: number;
  addLocationYearlyPaisa: number;
}

// Editable row in rupees (strings for inputs).
interface Row {
  planName: string;
  monthly: string;
  quarterly: string;
  yearly: string;
  addMonthly: string;
  addQuarterly: string;
  addYearly: string;
}

const rupees = (paise: number) => (paise ? String(paise / 100) : "");
const toPaise = (rupeesStr: string) => Math.max(0, Math.round(Number(rupeesStr || 0) * 100)) || 0;

const FIELDS: { key: keyof Row; label: string }[] = [
  { key: "monthly", label: "Monthly" },
  { key: "addMonthly", label: "Add Loc (mo)" },
  { key: "quarterly", label: "Quarterly" },
  { key: "addQuarterly", label: "Add Loc (qtr)" },
  { key: "yearly", label: "Yearly" },
  { key: "addYearly", label: "Add Loc (yr)" },
];

export default function PlanPricingPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading…</p>;
  return <PlanPricingWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} auth={auth} />;
}

function PlanPricingWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, loading, signOut } = auth;
  const { isCurrent, invalidated } = useScopedUiSession();
  const canWrite = Boolean(user && canManagePlatformFinance(user.platformRole));
  const [readReady, setReadReady] = useState(false);
  const readVersion = useRef(0);
  const [scope, setScope] = useState<Scope>("PARTNER");
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingRows, setLoadingRows] = useState(true);

  const load = useCallback(async (s: Scope, signal?: AbortSignal) => {
    if (!isCurrent()) return;
    const version = ++readVersion.current;
    setReadReady(false);
    setLoadingRows(true);
    try {
      setErr(null);
      const data = await api.get<PricingRowApi[]>(`/api/v1/admin/plan-pricing?scope=${s}`, { signal });
      if (signal?.aborted || !isCurrent() || version !== readVersion.current) return;
      setRows(
        data.map((r) => ({
          planName: r.planName,
          monthly: rupees(r.monthlyPaisa),
          quarterly: rupees(r.quarterlyPaisa),
          yearly: rupees(r.yearlyPaisa),
          addMonthly: rupees(r.addLocationMonthlyPaisa),
          addQuarterly: rupees(r.addLocationQuarterlyPaisa),
          addYearly: rupees(r.addLocationYearlyPaisa),
        })),
      );
      setReadReady(true);
    } catch (e) {
      if (!signal?.aborted && isCurrent() && version === readVersion.current) setErr(e instanceof ApiClientError ? e.message : "Unable to load pricing (Super Admin only).");
    } finally {
      if (!signal?.aborted && isCurrent() && version === readVersion.current) setLoadingRows(false);
    }
  }, [isCurrent]);

  useEffect(() => {
    setNotice(null);
    const controller = new AbortController();
    if (user) void load(scope, controller.signal);
    return () => controller.abort();
  }, [user, scope, load]);

  function setCell(i: number, key: keyof Row, value: string) {
    if (!canWrite || !readReady || busy || !isCurrent()) return;
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  }

  async function save() {
    if (!canWrite || !readReady || busy || !isCurrent()) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const plans = rows
        .filter((r) => r.planName.trim())
        .map((r, i) => ({
          planName: r.planName.trim(),
          sortOrder: i,
          monthlyPaisa: toPaise(r.monthly),
          quarterlyPaisa: toPaise(r.quarterly),
          yearlyPaisa: toPaise(r.yearly),
          addLocationMonthlyPaisa: toPaise(r.addMonthly),
          addLocationQuarterlyPaisa: toPaise(r.addQuarterly),
          addLocationYearlyPaisa: toPaise(r.addYearly),
        }));
      await api.put("/api/v1/admin/plan-pricing", { scope, plans });
      if (!isCurrent()) return;
      await load(scope);
      if (isCurrent()) setNotice("Planning defaults saved. Published prices are unchanged.");
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to update pricing.");
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }

  if (invalidated) return <p role="status" className="p-8 text-sm">The browser account changed. Reopen pricing to continue.</p>;
  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Super Admin</p>
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Commercial pricing</h1>
        <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">
          Manage customer subscriptions and partner charges separately. Each catalog below controls its own published offers.
        </p>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <section className="nx-surface flex flex-col p-5">
          <h2 className="font-semibold text-[var(--nx-text)]">Direct customer plans</h2>
          <p className="mb-5 mt-2 flex-1 text-sm leading-6 text-[var(--nx-muted)]">Software plans sold by Nexa Flow. These prices appear on public Pricing and in direct customer Billing and checkout.</p>
          <Link href="/billing" className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4">Manage customer plans</Link>
        </section>
        <section className="nx-surface flex flex-col p-5">
          <h2 className="font-semibold text-[var(--nx-text)]">Partner subscriptions and wholesale</h2>
          <p className="mb-5 mt-2 flex-1 text-sm leading-6 text-[var(--nx-muted)]">Set the partner subscription fee, term and the customer account charges paid by that partner.</p>
          <Link href="/partner-tiers" className="nx-workspace-button min-h-12 px-4">Manage partner tiers</Link>
        </section>
        <section className="nx-surface flex flex-col p-5">
          <h2 className="font-semibold text-[var(--nx-text)]">White-label customer prices</h2>
          <p className="mb-5 mt-2 flex-1 text-sm leading-6 text-[var(--nx-muted)]">White-label owners publish their own customer prices from Customer pricing. Those offers do not change Nexa Flow plans or wholesale charges.</p>
          <Link href="/partners" className="nx-workspace-button min-h-12 px-4">View partner accounts</Link>
        </section>
      </div>

      {!canWrite && <p role="status" className="nx-surface mb-4 p-3 text-sm">Your role can read planning prices. Changes require Owner or Finance.</p>}
      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}{!readReady && <button type="button" onClick={() => void load(scope)} className="nx-workspace-button ms-3 min-h-11 px-4">Retry planning data</button>}</div>}
      {notice && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <details className="nx-surface p-5">
        <summary className="cursor-pointer text-base font-semibold text-[var(--nx-text)]">Legacy planning defaults</summary>
        <p className="mb-5 mt-3 max-w-4xl text-sm leading-6 text-[var(--nx-muted)]">This saved matrix is for planning. Saving it does not change published customer prices, partner fees, wholesale charges or retail offers. Use the catalog controls above to change effective prices.</p>
      <div className="mb-4 inline-flex rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 shadow-sm">
        {(["PARTNER", "SELF"] as Scope[]).map((s) => (
          <button
            key={s}
            disabled={busy}
            aria-pressed={scope === s}
            onClick={() => { if (scope !== s) { setRows([]); setScope(s); } }}
            className={`nx-workspace-button min-h-12 px-4 ${scope === s ? "nx-workspace-button-primary" : ""}`}
          >
            {s === "PARTNER" ? "Partner planning" : "Direct customer planning"}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Plan name</th>
              {FIELDS.map((f) => (
                <th key={f.key} className="px-3 py-3 text-right">{f.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="px-4 py-2">
                  <input
                    value={r.planName}
                    aria-label={`Planning plan name ${i + 1}`}
                    disabled={!canWrite || !readReady || busy}
                    onChange={(e) => setCell(i, "planName", e.target.value)}
                    placeholder="Plan name"
                    className="nx-workspace-field min-h-11 w-36"
                  />
                </td>
                {FIELDS.map((f) => (
                  <td key={f.key} className="px-3 py-2 text-right">
                    <input
                      type="number"
                      aria-label={`${r.planName || `Planning row ${i + 1}`} ${f.label}`}
                      disabled={!canWrite || !readReady || busy}
                      min={0}
                      value={r[f.key]}
                      onChange={(e) => setCell(i, f.key, e.target.value)}
                      placeholder="0"
                      className="nx-workspace-field min-h-11 w-24 text-right"
                    />
                  </td>
                ))}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={FIELDS.length + 1} className="px-4 py-8 text-center text-sm text-slate-500">
                  {loadingRows ? "Loading planning rows…" : "No planning rows saved. Add a row below when you need one."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          onClick={() => { if (canWrite && readReady && !busy && isCurrent()) setRows((prev) => [...prev, { planName: "", monthly: "", quarterly: "", yearly: "", addMonthly: "", addQuarterly: "", addYearly: "" }]); }}
          disabled={!canWrite || !readReady || busy || loadingRows}
          className="nx-workspace-button min-h-12 px-4"
        >
          + Add plan
        </button>
        <button
          onClick={() => void save()}
          disabled={!canWrite || !readReady || busy || loadingRows}
          className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4"
        >
          {busy ? "Saving..." : "Save planning defaults"}
        </button>
      </div>
      </details>
    </DashboardShell>
  );
}
