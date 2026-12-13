"use client";

// SuperAdmin → Partner commissions payout console (T-031). Lists every
// white-label partner with rate + accrued/paid totals; set the rate and
// record payouts against the built partner-commissions APIs.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { NxPageHeader, NxTable } from "../../src/components/ui/Nexa";

interface PartnerRow {
  partnerTenantId: string;
  name: string;
  commissionPercent: number;
  accruedAmount: number;
  reservedAmount: number;
  paidAmount: number;
  currency: string | null;
  taxProfileStatus: string | null;
  withholdingRate: number | null;
}

interface Settlement {
  id: string;
  partnerTenantId: string;
  partnerName: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  grossAmount: number;
  withholdingRate: number;
  taxWithheldAmount: number;
  netAmount: number;
  commissionCount: number;
  status: "DRAFT" | "APPROVED" | "PROCESSING" | "PAID" | "RECONCILED" | "FAILED" | "CANCELLED";
  payoutProvider: string;
  payoutRef: string | null;
  paidAmount: number | null;
  discrepancyAmount: number | null;
  taxDocumentNumber: string;
  reconciliationNote: string | null;
  createdAt: string;
}

function priorMonthRange() {
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1));
  return {
    start: start.toISOString().slice(0, 10),
    end: new Date(end.getTime() - 1).toISOString().slice(0, 10),
  };
}

function money(amountSmallest: number, currency: string | null): string {
  const v = (amountSmallest / 100).toFixed(2);
  return currency === "USD" ? `$${v}` : `₹${v}`;
}

export default function PartnerCommissionsConsolePage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  const [rows, setRows] = useState<PartnerRow[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rateDraft, setRateDraft] = useState<Record<string, string>>({});
  const [payoutRef, setPayoutRef] = useState<Record<string, string>>({});
  const [paidAmount, setPaidAmount] = useState<Record<string, string>>({});
  const [settlementNote, setSettlementNote] = useState<Record<string, string>>({});
  const [withholdingDraft, setWithholdingDraft] = useState<Record<string, string>>({});
  const initialRange = priorMonthRange();
  const [periodStart, setPeriodStart] = useState(initialRange.start);
  const [periodEnd, setPeriodEnd] = useState(initialRange.end);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      const [data, settlementData] = await Promise.all([
        api.get<PartnerRow[]>("/api/v1/partner-commissions/partners"),
        api.get<Settlement[]>("/api/v1/partner-commissions/settlements"),
      ]);
      setRows(data);
      setSettlements(settlementData);
      setRateDraft(
        Object.fromEntries(data.map((r) => [r.partnerTenantId, String(r.commissionPercent)])),
      );
      setWithholdingDraft(
        Object.fromEntries(data.map((r) => [r.partnerTenantId, String(r.withholdingRate ?? 0)])),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load partners.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function saveRate(partnerId: string) {
    const percent = Number(rateDraft[partnerId]);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setErr("Rate must be between 0 and 100.");
      return;
    }
    setBusy(partnerId);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/partner-commissions/${partnerId}/rate`, { percent });
      setNotice("Commission rate updated.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Rate update failed.");
    } finally {
      setBusy(null);
    }
  }

  async function verifyTaxProfile(partnerId: string) {
    const withholdingRate = Number(withholdingDraft[partnerId]);
    if (!Number.isFinite(withholdingRate) || withholdingRate < 0 || withholdingRate > 100) {
      setErr("Withholding rate must be between 0 and 100.");
      return;
    }
    setBusy(`tax:${partnerId}`);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/partner-commissions/tax-profile/${partnerId}/review`, {
        status: "VERIFIED",
        withholdingRate,
      });
      setNotice("Tax profile verified. Settlement generation is now enabled.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Tax verification failed.");
    } finally {
      setBusy(null);
    }
  }

  async function generateSettlement(partner: PartnerRow) {
    if (!periodStart || !periodEnd) return;
    setBusy(`generate:${partner.partnerTenantId}`);
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/partner-commissions/settlements/generate", {
        partnerId: partner.partnerTenantId,
        periodStart: new Date(`${periodStart}T00:00:00.000Z`).toISOString(),
        periodEnd: new Date(`${periodEnd}T23:59:59.999Z`).toISOString(),
        currency: partner.currency ?? "INR",
      });
      setNotice(`Settlement draft generated for ${partner.name}.`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Settlement generation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function settlementAction(
    settlement: Settlement,
    action: "approve" | "dispatch" | "paid" | "reconcile" | "cancel",
  ) {
    setBusy(settlement.id);
    setErr(null);
    setNotice(null);
    try {
      let body: Record<string, unknown> = {};
      if (action === "dispatch") body = { payoutProvider: "MANUAL" };
      if (action === "paid") {
        const ref = payoutRef[settlement.id]?.trim();
        const amount = Math.round(Number(paidAmount[settlement.id] ?? (settlement.netAmount / 100).toFixed(2)) * 100);
        if (!ref || ref.length < 3 || !Number.isInteger(amount) || amount < 0) {
          throw new Error("Enter a valid payout reference and paid amount.");
        }
        body = { payoutRef: ref, paidAmount: amount };
      }
      if (action === "reconcile") body = { note: settlementNote[settlement.id]?.trim() || null };
      if (action === "cancel") {
        const note = settlementNote[settlement.id]?.trim();
        if (!note) throw new Error("Add a cancellation reason first.");
        body = { note, failed: false };
      }
      await api.post(`/api/v1/partner-commissions/settlements/${settlement.id}/${action}`, body);
      setNotice(`Settlement ${action} step completed and audited.`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function downloadTaxDocument(settlement: Settlement) {
    try {
      const document = await api.get<{ taxDocumentNumber: string; taxDocument: unknown }>(
        `/api/v1/partner-commissions/settlements/${settlement.id}/tax-document`,
      );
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
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  const totalAccrued = rows.reduce((s, r) => s + r.accruedAmount, 0);
  const totalReserved = rows.reduce((s, r) => s + r.reservedAmount, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paidAmount, 0);
  const currency = rows.find((r) => r.currency)?.currency ?? "INR";
  const platformRole = user.platformRole ?? "OWNER";
  const canFinance = platformRole === "OWNER" || platformRole === "FINANCE";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <NxPageHeader
        kicker="Platform"
        title="Partner commissions"
        subtitle="Generate immutable payout batches, apply verified withholding, record transfers and reconcile every partner settlement."
      />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-soft">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Total awaiting payout</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{money(totalAccrued, currency)}</p>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-soft">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Reserved in batches</p>
          <p className="mt-1 text-2xl font-bold text-indigo-600">{money(totalReserved, currency)}</p>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-soft">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Total paid out</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{money(totalPaid, currency)}</p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="mr-auto">
          <p className="text-sm font-semibold text-slate-900">Settlement period</p>
          <p className="text-xs text-slate-500">Only accrued rows inside this completed range are reserved.</p>
        </div>
        <label className="text-xs text-slate-500">
          Start
          <input type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900" />
        </label>
        <label className="text-xs text-slate-500">
          End
          <input type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900" />
        </label>
      </div>

      <NxTable
        headers={[
          "Partner",
          { label: "Commission", align: "center" },
          { label: "Tax profile", align: "center" },
          { label: "Accrued", align: "right" },
          { label: "Reserved", align: "right" },
          { label: "Settlement", align: "right" },
        ]}
        isEmpty={rows.length === 0}
        empty="No white-label partners yet."
      >
        {rows.map((r) => (
          <tr key={r.partnerTenantId}>
            <td className="px-4 py-3 font-medium">{r.name}</td>
            <td className="px-4 py-3">
              <div className="flex items-center justify-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={rateDraft[r.partnerTenantId] ?? ""}
                  onChange={(e) =>
                    setRateDraft((d) => ({ ...d, [r.partnerTenantId]: e.target.value }))
                  }
                  disabled={!canFinance}
                  className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right text-sm disabled:bg-slate-50"
                />
                <span className="text-xs text-slate-400">%</span>
                <button
                  onClick={() => void saveRate(r.partnerTenantId)}
                  disabled={!canFinance || busy === r.partnerTenantId}
                  className="ml-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </td>
            <td className="px-4 py-3 text-center">
              <div className="flex flex-col items-center gap-1">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${r.taxProfileStatus === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : r.taxProfileStatus === "REJECTED" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
                  {(r.taxProfileStatus ?? "MISSING").toLowerCase()}
                </span>
                {r.taxProfileStatus && canFinance && (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={withholdingDraft[r.partnerTenantId] ?? "0"}
                      onChange={(event) => setWithholdingDraft((current) => ({ ...current, [r.partnerTenantId]: event.target.value }))}
                      className="w-16 rounded border border-slate-200 px-1.5 py-1 text-right text-xs"
                    />
                    <span className="text-[10px] text-slate-400">%</span>
                    <button type="button" onClick={() => void verifyTaxProfile(r.partnerTenantId)} disabled={busy === `tax:${r.partnerTenantId}`} className="rounded border border-slate-200 px-2 py-1 text-[10px] font-medium hover:bg-slate-50 disabled:opacity-50">
                      Verify
                    </button>
                  </div>
                )}
              </div>
            </td>
            <td className="px-4 py-3 text-right font-semibold text-amber-600">
              {money(r.accruedAmount, r.currency)}
            </td>
            <td className="px-4 py-3 text-right font-medium text-indigo-600">
              {money(r.reservedAmount, r.currency)}
            </td>
            <td className="px-4 py-3">
              <div className="flex justify-end">
                <button
                  onClick={() => void generateSettlement(r)}
                  disabled={!canFinance || busy === `generate:${r.partnerTenantId}` || r.accruedAmount === 0 || r.taxProfileStatus !== "VERIFIED"}
                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  {busy === `generate:${r.partnerTenantId}` ? "Generating…" : "Generate batch"}
                </button>
              </div>
            </td>
          </tr>
        ))}
      </NxTable>

      <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Settlement lifecycle</h2>
          <p className="mt-0.5 text-xs text-slate-500">Draft → approval → dispatch → paid → reconciled. Cancellation releases reserved commission rows.</p>
        </div>
        <div className="divide-y divide-slate-100">
          {settlements.length === 0 && <div className="px-4 py-10 text-center text-sm text-slate-500">No settlement batches yet.</div>}
          {settlements.map((settlement) => (
            <article key={settlement.id} className="grid gap-4 px-4 py-4 xl:grid-cols-[1fr_460px]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{settlement.partnerName}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${settlement.status === "RECONCILED" ? "bg-emerald-50 text-emerald-700" : settlement.status === "FAILED" || settlement.status === "CANCELLED" ? "bg-rose-50 text-rose-700" : "bg-indigo-50 text-indigo-700"}`}>{settlement.status.toLowerCase()}</span>
                  <span className="font-mono text-[11px] text-slate-400">{settlement.taxDocumentNumber}</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                  <div><p className="text-slate-400">Gross</p><p className="font-semibold">{money(settlement.grossAmount, settlement.currency)}</p></div>
                  <div><p className="text-slate-400">Withheld</p><p className="font-semibold">{money(settlement.taxWithheldAmount, settlement.currency)}</p></div>
                  <div><p className="text-slate-400">Net</p><p className="font-semibold text-indigo-700">{money(settlement.netAmount, settlement.currency)}</p></div>
                  <div><p className="text-slate-400">Paid</p><p className="font-semibold">{settlement.paidAmount === null ? "—" : money(settlement.paidAmount, settlement.currency)}</p></div>
                  <div><p className="text-slate-400">Rows</p><p className="font-semibold">{settlement.commissionCount}</p></div>
                </div>
                <p className="mt-2 text-[11px] text-slate-500">{new Date(settlement.periodStart).toLocaleDateString()} – {new Date(settlement.periodEnd).toLocaleDateString()} · {settlement.payoutProvider}{settlement.payoutRef ? ` · ${settlement.payoutRef}` : ""}</p>
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => void downloadTaxDocument(settlement)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50">Tax document</button>
                  {canFinance && settlement.status === "DRAFT" && <button type="button" onClick={() => void settlementAction(settlement, "approve")} disabled={busy === settlement.id} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Approve</button>}
                  {canFinance && settlement.status === "APPROVED" && <button type="button" onClick={() => void settlementAction(settlement, "dispatch")} disabled={busy === settlement.id} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Dispatch</button>}
                </div>
                {canFinance && settlement.status === "PROCESSING" && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <input value={payoutRef[settlement.id] ?? ""} onChange={(event) => setPayoutRef((current) => ({ ...current, [settlement.id]: event.target.value }))} placeholder="UTR / payout ref" className="w-36 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
                    <input type="number" min={0} step="0.01" value={paidAmount[settlement.id] ?? (settlement.netAmount / 100).toFixed(2)} onChange={(event) => setPaidAmount((current) => ({ ...current, [settlement.id]: event.target.value }))} className="w-28 rounded-lg border border-slate-200 px-2 py-1.5 text-right text-xs" />
                    <button type="button" onClick={() => void settlementAction(settlement, "paid")} disabled={busy === settlement.id} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Record paid</button>
                  </div>
                )}
                {canFinance && ["DRAFT", "APPROVED", "PROCESSING", "PAID"].includes(settlement.status) && (
                  <div className="flex justify-end gap-2">
                    <input value={settlementNote[settlement.id] ?? ""} onChange={(event) => setSettlementNote((current) => ({ ...current, [settlement.id]: event.target.value }))} placeholder={settlement.status === "PAID" ? "Reconciliation note" : "Cancellation reason"} className="min-w-48 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
                    {settlement.status === "PAID" ? <button type="button" onClick={() => void settlementAction(settlement, "reconcile")} disabled={busy === settlement.id} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">Reconcile</button> : <button type="button" onClick={() => void settlementAction(settlement, "cancel")} disabled={busy === settlement.id} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 disabled:opacity-50">Cancel</button>}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
    </DashboardShell>
  );
}
