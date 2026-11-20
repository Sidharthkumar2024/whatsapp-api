"use client";

// Effective catalogs use Plan, PartnerTier and tenant-owned PartnerRetailPrice.
// Preserve the older planning matrix without presenting it as live pricing.

import Link from "next/link";
import { ArrowUpRight, Building2, ChevronDown, Package, Store } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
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

const catalogs = [
  {
    title: "Direct customer plans",
    description: "Manage the software plans shown on Nexa Flow’s public pricing page and direct customer checkout.",
    href: "/billing",
    action: "Manage customer plans",
    icon: Package,
  },
  {
    title: "Partner subscriptions and wholesale",
    description: "Set partner subscription fees, billing terms and the wholesale cost per customer account.",
    href: "/partner-tiers",
    action: "Manage partner tiers",
    icon: Building2,
  },
  {
    title: "White-label customer prices",
    description: "Each white-label owner sets and publishes the prices shown in their own customer portal.",
    href: "/partner-overview",
    action: "View partner accounts",
    icon: Store,
  },
] as const;

const FIELDS: { key: Exclude<keyof Row, "planName">; label: string }[] = [
  { key: "monthly", label: "Monthly" },
  { key: "addMonthly", label: "Add Loc (mo)" },
  { key: "quarterly", label: "Quarterly" },
  { key: "addQuarterly", label: "Add Loc (qtr)" },
  { key: "yearly", label: "Yearly" },
  { key: "addYearly", label: "Add Loc (yr)" },
];

export default function PlanPricingPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [scope, setScope] = useState<Scope>("PARTNER");
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingRows, setLoadingRows] = useState(true);
  const [loadedScope, setLoadedScope] = useState<Scope | null>(null);
  const canEdit = user != null && ["OWNER", "FINANCE"].includes(user.platformRole ?? "OWNER");

  const load = useCallback(async (s: Scope, signal?: AbortSignal) => {
    setLoadingRows(true);
    setLoadedScope(null);
    try {
      setErr(null);
      const data = await api.get<PricingRowApi[]>(`/api/v1/admin/plan-pricing?scope=${s}`, { signal });
      if (signal?.aborted) return;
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
      setLoadedScope(s);
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load pricing (Super Admin only).");
    } finally {
      if (!signal?.aborted) setLoadingRows(false);
    }
  }, []);

  useEffect(() => {
    setNotice(null);
    const controller = new AbortController();
    if (user) void load(scope, controller.signal);
    return () => controller.abort();
  }, [user, scope, load]);

  function setCell(i: number, key: keyof Row, value: string) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  }

  async function save() {
    if (!canEdit || loadedScope !== scope || busy || loadingRows) return;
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
      await load(scope);
      setNotice("Planning defaults saved. Published prices are unchanged.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update pricing.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Commercial pricing</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
          Manage published customer plans, partner fees and white-label offers.
        </p>
      </header>

      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {catalogs.map(({ title, description, href, action, icon: Icon }, index) => (
          <section key={href} className="nx-surface flex min-w-0 flex-col gap-4 p-5 sm:p-6">
            <span className="grid size-10 place-items-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
              <Icon aria-hidden="true" className="size-5 text-[var(--nx-text)]" />
            </span>
            <div className="flex-1">
              <h2 className="font-semibold text-[var(--nx-text)]">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">{description}</p>
            </div>
            <Link href={href} className={`nx-workspace-button inline-flex min-h-11 items-center justify-between gap-3 px-4 ${index === 0 ? "nx-workspace-button-primary" : ""}`}>
              {action}<ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </section>
        ))}
      </div>

      <details className="nx-surface group p-4 sm:p-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 py-2 font-semibold text-[var(--nx-text)] [&::-webkit-details-marker]:hidden">
          Legacy planning defaults
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="mt-4 border-t border-[var(--nx-border)] pt-4">
          <p className="mb-4 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">This saved matrix is for planning. The catalogs above control published prices.</p>
          {err && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {err}
              {loadedScope !== scope && <button type="button" onClick={() => void load(scope)} className="nx-workspace-button min-h-11 px-4">Retry</button>}
            </div>
          )}
          {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Planning scope">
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

          <div className="overflow-x-auto rounded-lg border border-[var(--nx-border)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-left text-xs font-semibold text-[var(--nx-muted)]">
                  <th className="px-4 py-3">Plan name</th>
                  {FIELDS.map((f) => (
                    <th key={f.key} className="px-3 py-3 text-right">{f.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2">
                      <input
                        readOnly={!canEdit || busy}
                        value={r.planName}
                        aria-label={`Planning plan name ${i + 1}`}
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
                          readOnly={!canEdit || busy}
                          min={0}
                          step="0.01"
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
                      {loadingRows ? "Loading planning rows…" : loadedScope !== scope ? "Planning rows are unavailable." : "No planning rows saved."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {canEdit && <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              onClick={() => setRows((prev) => [...prev, { planName: "", monthly: "", quarterly: "", yearly: "", addMonthly: "", addQuarterly: "", addYearly: "" }])}
              disabled={busy || loadingRows || loadedScope !== scope}
              className="nx-workspace-button min-h-12 px-4"
            >
              + Add plan
            </button>
            <button
              onClick={() => void save()}
              disabled={busy || loadingRows || loadedScope !== scope}
              className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4"
            >
              {busy ? "Saving..." : "Save planning defaults"}
            </button>
          </div>}
        </div>
      </details>
    </DashboardShell>
  );
}
