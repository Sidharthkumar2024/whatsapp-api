"use client";

// Partner → Commissions (T-031). The partner's earnings ledger: every
// child-customer recharge accrues `commissionPercent`% for the partner.
// SuperAdmin marks accrued rows PAID with a payout reference; this page
// is the partner-side report.

import { useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface CommissionRow {
  id: string;
  customerName: string;
  sourceType: string;
  amount: number;
  currency: string;
  commissionPercent: number;
  commissionAmount: number;
  status: string;
  paidAt: string | null;
  payoutRef: string | null;
  createdAt: string;
}

interface CommissionsResponse {
  partner: { id: string; name: string | null; commissionPercent: number };
  summary: {
    accruedAmount: number;
    reservedAmount: number;
    paidAmount: number;
    accruedCount: number;
    reservedCount: number;
    paidCount: number;
    currency: string | null;
  };
  items: CommissionRow[];
  total: number;
  page: number;
  limit: number;
}

interface TaxProfile {
  legalName: string;
  country: string;
  taxId: string | null;
  gstin: string | null;
  pan: string | null;
  status: string;
  withholdingRate: number;
  rejectionReason: string | null;
}

interface Settlement {
  id: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  grossAmount: number;
  taxWithheldAmount: number;
  netAmount: number;
  commissionCount: number;
  status: string;
  payoutRef: string | null;
  paidAmount: number | null;
  discrepancyAmount: number | null;
  taxDocumentNumber: string;
  createdAt: string;
}

function money(amountSmallest: number, currency: string | null): string {
  const v = (amountSmallest / 100).toFixed(2);
  return currency === "INR" ? `₹${v}` : `${currency ?? ""} ${v}`.trim();
}

export default function PartnerCommissionsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const [data, setData] = useState<CommissionsResponse | null>(null);
  const [taxProfile, setTaxProfile] = useState<TaxProfile | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [status, setStatus] = useState<"" | "ACCRUED" | "RESERVED" | "PAID">("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [taxDraft, setTaxDraft] = useState({ legalName: "", country: "IN", taxId: "", gstin: "", pan: "" });

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    Promise.all([
      api.get<CommissionsResponse>(
        `/api/v1/partner-commissions${params.size ? `?${params}` : ""}`,
      ),
      api.get<TaxProfile | null>("/api/v1/partner-commissions/tax-profile"),
      api.get<Settlement[]>("/api/v1/partner-commissions/settlements"),
    ])
      .then(([commissions, profile, settlementRows]) => {
        setData(commissions);
        setTaxProfile(profile);
        setSettlements(settlementRows);
        if (profile) {
          setTaxDraft({
            legalName: profile.legalName,
            country: profile.country,
            taxId: profile.taxId ?? "",
            gstin: profile.gstin ?? "",
            pan: profile.pan ?? "",
          });
        }
      })
      .catch((e) =>
        setErr(e instanceof ApiClientError ? e.message : "Unable to load commissions."),
      );
  }, [user, status]);

  async function saveTaxProfile() {
    if (taxDraft.legalName.trim().length < 2) {
      setErr("Enter the registered legal name.");
      return;
    }
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const profile = await api.put<TaxProfile>("/api/v1/partner-commissions/tax-profile", {
        legalName: taxDraft.legalName.trim(),
        country: taxDraft.country,
        taxId: taxDraft.taxId.trim() || null,
        gstin: taxDraft.gstin.trim() || null,
        pan: taxDraft.pan.trim() || null,
      });
      setTaxProfile(profile);
      setNotice("Tax identity submitted for platform verification.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save tax profile.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadTaxDocument(settlement: Settlement) {
    try {
      const document = await api.get<{ taxDocumentNumber: string; taxDocument: unknown }>(`/api/v1/partner-commissions/settlements/${settlement.id}/tax-document`);
      const blob = new Blob([JSON.stringify(document.taxDocument, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = href;
      anchor.download = `${document.taxDocumentNumber}.json`;
      anchor.click();
      URL.revokeObjectURL(href);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to download tax document.");
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Partner</p>
        <h1 className="text-2xl font-semibold">Commissions</h1>
        <p className="text-sm text-[var(--nx-muted)]">
          You earn {data?.partner.commissionPercent ?? 0}% of every customer
          recharge. Accrued amounts are paid out by the platform with a payout
          reference.
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <section className="mb-6 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">Tax & payout identity</h2>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">A verified profile is required before the platform can generate a settlement batch.</p>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${taxProfile?.status === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : taxProfile?.status === "REJECTED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
            {(taxProfile?.status ?? "NOT SUBMITTED").toLowerCase()}
          </span>
        </div>
        {taxProfile?.rejectionReason && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{taxProfile.rejectionReason}</div>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs text-[var(--nx-muted)]">Legal name<input value={taxDraft.legalName} onChange={(event) => setTaxDraft((current) => ({ ...current, legalName: event.target.value }))} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">Country<input value={taxDraft.country} maxLength={2} onChange={(event) => setTaxDraft((current) => ({ ...current, country: event.target.value.toUpperCase() }))} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">Tax ID<input value={taxDraft.taxId} onChange={(event) => setTaxDraft((current) => ({ ...current, taxId: event.target.value }))} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">GSTIN<input value={taxDraft.gstin} onChange={(event) => setTaxDraft((current) => ({ ...current, gstin: event.target.value.toUpperCase() }))} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">PAN<input value={taxDraft.pan} onChange={(event) => setTaxDraft((current) => ({ ...current, pan: event.target.value.toUpperCase() }))} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-[var(--nx-muted)]">Current withholding: {taxProfile?.withholdingRate ?? 0}%</p>
          <button type="button" onClick={() => void saveTaxProfile()} disabled={busy} className="min-h-12 rounded-lg bg-[#0b8560] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0b7454] disabled:opacity-50">{busy ? "Saving…" : "Submit for verification"}</button>
        </div>
      </section>

      {data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
              Awaiting payout
            </p>
            <p className="mt-1 text-2xl font-semibold text-amber-600">
              {money(data.summary.accruedAmount, data.summary.currency)}
            </p>
            <p className="text-xs text-[var(--nx-muted)]">{data.summary.accruedCount} accrual(s)</p>
          </div>
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">Reserved in settlement</p>
            <p className="mt-1 text-2xl font-semibold text-indigo-600">{money(data.summary.reservedAmount, data.summary.currency)}</p>
            <p className="text-xs text-[var(--nx-muted)]">{data.summary.reservedCount} reserved accrual(s)</p>
          </div>
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
              Paid out
            </p>
            <p className="mt-1 text-2xl font-semibold text-emerald-600">
              {money(data.summary.paidAmount, data.summary.currency)}
            </p>
            <p className="text-xs text-[var(--nx-muted)]">{data.summary.paidCount} accrual(s)</p>
          </div>
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
              Commission rate
            </p>
            <p className="mt-1 text-2xl font-semibold text-[var(--nx-text)]">
              {data.partner.commissionPercent}%
            </p>
            <p className="text-xs text-[var(--nx-muted)]">of customer recharges</p>
          </div>
        </div>
      )}

      <div className="mb-3 flex items-center gap-2">
        {(["", "ACCRUED", "RESERVED", "PAID"] as const).map((s) => (
          <button
            key={s || "all"}
            onClick={() => setStatus(s)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              status === s
                ? "min-h-12 bg-[#0b8560] text-white"
                : "border border-[var(--nx-border)] text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)]"
            }`}
          >
            {s === "" ? "All" : s === "ACCRUED" ? "Awaiting payout" : s === "RESERVED" ? "In settlement" : "Paid"}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]">
        <table className="min-w-[640px] w-full text-sm">
          <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
            <tr>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3 text-right">Recharge</th>
              <th className="px-4 py-3 text-right">Rate</th>
              <th className="px-4 py-3 text-right">Commission</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {(data?.items ?? []).map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-3 font-medium">{row.customerName}</td>
                <td className="px-4 py-3 text-[var(--nx-muted)]">{row.sourceType}</td>
                <td className="px-4 py-3 text-right">{money(row.amount, row.currency)}</td>
                <td className="px-4 py-3 text-right">{row.commissionPercent}%</td>
                <td className="px-4 py-3 text-right font-semibold">
                  {money(row.commissionAmount, row.currency)}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.status === "PAID"
                        ? "bg-emerald-50 text-emerald-700"
                        : row.status === "RESERVED"
                          ? "bg-indigo-50 text-indigo-700"
                          : "bg-amber-50 text-amber-700"
                    }`}
                    title={row.payoutRef ? `Payout ${row.payoutRef}` : undefined}
                  >
                    {row.status === "PAID" ? "Paid" : row.status === "RESERVED" ? "Reserved" : "Accrued"}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">
                  {new Date(row.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
            {data && data.items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">
                  No commissions yet. They accrue automatically when your
                  customers recharge their wallets.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <section className="mt-8 overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
        <div className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-4 py-3">
          <h2 className="text-sm font-semibold text-[var(--nx-text)]">Settlement & tax documents</h2>
          <p className="mt-0.5 text-xs text-[var(--nx-muted)]">Track approval, payout and reconciliation without sharing bank credentials with staff.</p>
        </div>
        <div className="divide-y divide-[var(--nx-border)]">
          {settlements.length === 0 && <div className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">No settlement batches yet.</div>}
          {settlements.map((settlement) => (
            <article key={settlement.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--nx-text)]">{money(settlement.netAmount, settlement.currency)} net payout</span>
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">{settlement.status.toLowerCase()}</span>
                  <span className="font-mono text-[11px] text-[var(--nx-muted)]">{settlement.taxDocumentNumber}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--nx-muted)]">Gross {money(settlement.grossAmount, settlement.currency)} · Tax {money(settlement.taxWithheldAmount, settlement.currency)} · {settlement.commissionCount} commission rows · {new Date(settlement.periodStart).toLocaleDateString()}–{new Date(settlement.periodEnd).toLocaleDateString()}</p>
                {settlement.payoutRef && <p className="mt-1 text-xs text-[var(--nx-muted)]">Payout reference {settlement.payoutRef}{settlement.discrepancyAmount ? ` · Difference ${money(settlement.discrepancyAmount, settlement.currency)}` : ""}</p>}
              </div>
              <button type="button" onClick={() => void downloadTaxDocument(settlement)} className="rounded-lg border border-[var(--nx-border)] px-3 py-2 text-xs font-medium hover:bg-[var(--nx-surface-raised)]">Download tax document</button>
            </article>
          ))}
        </div>
      </section>
    </PartnerShell>
  );
}
