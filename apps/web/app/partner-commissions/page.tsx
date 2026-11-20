"use client";

import { ArrowUpRight, Download, Settings2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import {
  PartnerOpsBadge, PartnerOpsDialog, PartnerOpsEmpty, PartnerOpsFacts, PartnerOpsFeedback, PartnerOpsField, PartnerOpsHeader,
  partnerOpsButton, partnerOpsDate, partnerOpsField, partnerOpsLabel, partnerOpsMoney, partnerOpsPrimary,
} from "../../src/components/PartnerOperationsUI";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

interface Partner {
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

const stages = {
  DRAFT: { tone: "neutral", label: "Draft" },
  APPROVED: { tone: "good", label: "Approved" },
  PROCESSING: { tone: "warning", label: "Processing" },
  PAID: { tone: "good", label: "Paid" },
  RECONCILED: { tone: "good", label: "Reconciled" },
  FAILED: { tone: "bad", label: "Failed" },
  CANCELLED: { tone: "bad", label: "Cancelled" },
} as const;

interface Settlement {
  id: string;
  partnerName: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  grossAmount: number;
  withholdingRate: number;
  taxWithheldAmount: number;
  netAmount: number;
  commissionCount: number;
  status: keyof typeof stages;
  payoutProvider: string;
  payoutRef: string | null;
  paidAmount: number | null;
  discrepancyAmount: number | null;
  taxDocumentNumber: string;
  reconciliationNote: string | null;
}

const partnerActions = {
  rate: { title: "Edit commission rate", notice: "Commission rate updated." },
  tax: { title: "Verify tax profile", notice: "Tax profile verified." },
  generate: { title: "Generate settlement draft", notice: "Settlement draft generated." },
} as const;
const settlementActions = {
  approve: { title: "Approve settlement", notice: "Settlement approved." },
  dispatch: { title: "Start manual payout", notice: "Manual payout marked as processing." },
  paid: { title: "Record payout", notice: "Payout recorded." },
  reconcile: { title: "Reconcile settlement", notice: "Settlement reconciled." },
  cancel: { title: "Cancel settlement", notice: "Settlement cancelled." },
} as const;

type PartnerAction = keyof typeof partnerActions;
type SettlementAction = keyof typeof settlementActions;
type Action = { kind: "partner"; partner: Partner; name: PartnerAction } |
  { kind: "settlement"; settlement: Settlement; name: SettlementAction };
const endpoint = "/api/v1/partner-commissions";

function previousPeriod() {
  const today = new Date();
  return {
    start: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)).toISOString().slice(0, 10),
  };
}

export default function PartnerCommissionsConsolePage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [data, setData] = useState<{ partners: Partner[]; settlements: Settlement[] } | null>(null);
  const [panel, setPanel] = useState<"partners" | "settlements">("partners");
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState("");
  const [period] = useState(previousPeriod);
  const writeLock = useRef(false);
  const userId = user?.id;
  const role = user?.platformRole ?? "OWNER";
  const canFinance = role === "OWNER" || role === "FINANCE";

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [partners, settlements] = await Promise.all([
        api.get<Partner[]>(`${endpoint}/partners`, { signal }),
        api.get<Settlement[]>(`${endpoint}/settlements`, { signal }),
      ]);
      if (!signal?.aborted) { setData({ partners, settlements }); setError(""); }
    } catch (caught) {
      if (!signal?.aborted) setError(caught instanceof ApiClientError ? caught.message : "Unable to load partner commissions.");
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const abort = new AbortController();
    void refresh(abort.signal);
    return () => abort.abort();
  }, [userId, refresh]);

  function open(next: Action) {
    setActionError("");
    setUncertain(false);
    setNotice("");
    setAction(next);
  }

  function dismissAction() {
    setAction(null);
    if (uncertain) {
      void refresh();
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !canFinance || uncertain || writeLock.current) return;
    const form = new FormData(event.currentTarget);
    const session = captureBrowserSession();
    writeLock.current = true;
    setBusy(true);
    setActionError("");
    try {
      if (action.kind === "partner") {
        const id = action.partner.partnerTenantId;
        if (action.name === "rate") {
          await api.patch(`${endpoint}/${id}/rate`, { percent: Number(form.get("percent")) });
        } else if (action.name === "tax") {
          await api.patch(`${endpoint}/tax-profile/${id}/review`, { status: "VERIFIED", withholdingRate: Number(form.get("percent")) });
        } else {
          const start = String(form.get("start") ?? "");
          const end = String(form.get("end") ?? "");
          if (!start || !end || start > end) { setActionError("Choose a start date on or before the end date."); return; }
          await api.post(`${endpoint}/settlements/generate`, {
            partnerId: id,
            periodStart: new Date(`${start}T00:00:00.000Z`).toISOString(),
            periodEnd: new Date(`${end}T23:59:59.999Z`).toISOString(),
            currency: action.partner.currency ?? "INR",
          });
        }
        if (!browserSessionIsCurrent(session)) return;
        setNotice(partnerActions[action.name].notice);
        if (action.name === "generate") { setPanel("settlements"); setStage("DRAFT"); setQuery(""); }
      } else {
        const payoutRef = String(form.get("payoutRef") ?? "").trim();
        const note = String(form.get("note") ?? "").trim();
        let body: Record<string, unknown> = {};
        if (action.name === "dispatch") body = { payoutProvider: "MANUAL" };
        if (action.name === "paid") {
          const paidAmount = Math.round(Number(form.get("paidAmount")) * 100);
          if (payoutRef.length < 3 || !Number.isSafeInteger(paidAmount) || paidAmount < 0) {
            setActionError("Enter the paid amount and a transfer reference of at least three characters."); return;
          }
          body = { payoutRef, paidAmount };
        }
        if (action.name === "reconcile") body = { note: note || null };
        if (action.name === "cancel") {
          if (!note) { setActionError("Enter a cancellation reason."); return; }
          body = { note, failed: false };
        }
        await api.post(`${endpoint}/settlements/${action.settlement.id}/${action.name}`, body);
        if (!browserSessionIsCurrent(session)) return;
        setNotice(settlementActions[action.name].notice);
        setStage("");
      }
      setAction(null);
      await refresh();
    } catch (caught) {
      if (browserSessionIsCurrent(session)) {
        const confirmedFailure = caught instanceof ApiClientError && caught.status >= 400 && caught.status < 500;
        setUncertain(!confirmedFailure);
        setActionError(confirmedFailure ? caught.message : "The result could not be confirmed. Refresh the current status before trying again.");
      }
    } finally {
      writeLock.current = false;
      setBusy(false);
    }
  }

  async function downloadTaxDocument(settlement: Settlement) {
    setError("");
    try {
      const file = await api.get<{ taxDocumentNumber: string; taxDocument: unknown }>(`${endpoint}/settlements/${settlement.id}/tax-document`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(file.taxDocument, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${file.taxDocumentNumber}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : "Unable to download the tax document.");
    }
  }

  if (loading || !user) return <p className="p-8 text-sm text-[var(--nx-muted)]">Loading partner commissions…</p>;

  const normalized = query.trim().toLowerCase();
  const partners = data?.partners.filter((partner) => !normalized || partner.name.toLowerCase().includes(normalized)) ?? [];
  const settlements = data?.settlements.filter((entry) => (!stage || entry.status === stage)
    && (!normalized || [entry.partnerName, entry.payoutRef ?? "", entry.taxDocumentNumber].some((value) => value.toLowerCase().includes(normalized)))) ?? [];
  const totals = new Map<string, [number, number, number]>();
  for (const partner of data?.partners ?? []) {
    const currency = partner.currency ?? "INR";
    const [accrued, reserved, paid] = totals.get(currency) ?? [0, 0, 0];
    totals.set(currency, [accrued + partner.accruedAmount, reserved + partner.reservedAmount, paid + partner.paidAmount]);
  }
  const title = action?.kind === "partner" ? partnerActions[action.name].title : action ? settlementActions[action.name].title : "";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <PartnerOpsHeader title="Partner commissions" description="Review earnings, configure rates and withholding, and track each payout batch through reconciliation.">
        {!canFinance && <PartnerOpsBadge>Read-only access</PartnerOpsBadge>}
      </PartnerOpsHeader>
      <PartnerOpsFeedback error={error} message={notice} />
      {error && <button type="button" onClick={() => void refresh()} className={`${partnerOpsButton} mb-4`}>Refresh</button>}
      {[...totals].map(([currency, [accrued, reserved, paid]]) => (
        <section key={currency} className="nx-surface mb-4 p-4 sm:p-5" aria-label={`Commission totals in ${currency}`}>
          <h2 className="mb-3 text-sm font-semibold text-[var(--nx-text)]">{currency} totals</h2>
          <PartnerOpsFacts items={[
            ["Awaiting payout", partnerOpsMoney(accrued, currency)], ["Reserved in batches", partnerOpsMoney(reserved, currency)], ["Paid", partnerOpsMoney(paid, currency)],
          ]} />
        </section>
      ))}

      <div className="nx-surface mb-5 space-y-4 p-4 sm:p-5">
        <div role="group" aria-label="Commission view" className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={panel === "partners"} className={partnerOpsButton} onClick={() => setPanel("partners")}>Partner rates</button>
          <button type="button" aria-pressed={panel === "settlements"} className={partnerOpsButton} onClick={() => setPanel("settlements")}>Settlement batches</button>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,auto)]">
          <PartnerOpsField label={panel === "partners" ? "Search partners" : "Search settlements"}>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={panel === "partners" ? "Partner name" : "Partner, tax document or payout reference"} className={partnerOpsField} />
          </PartnerOpsField>
          {panel === "settlements" && <PartnerOpsField label="Settlement status">
            <select value={stage} onChange={(event) => setStage(event.target.value)} className={partnerOpsField}>
              <option value="">All statuses</option>
              {Object.entries(stages).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
            </select>
          </PartnerOpsField>}
        </div>
      </div>
      {!data && !error && <PartnerOpsEmpty>Loading partner commissions…</PartnerOpsEmpty>}

      {data && panel === "partners" && (
        <section aria-label="Partner rates">
          {partners.length === 0 && <PartnerOpsEmpty>{normalized ? "No partners match your search." : "No partner commission accounts yet."}</PartnerOpsEmpty>}
          <ul className="grid gap-4 xl:grid-cols-2">
            {partners.map((partner) => (
              <li key={partner.partnerTenantId} className="nx-surface min-w-0 p-4 sm:p-5">
                <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <h2 className="min-w-0 break-words font-semibold text-[var(--nx-text)]">{partner.name}</h2>
                  <PartnerOpsBadge tone={partner.taxProfileStatus === "VERIFIED" ? "good" : partner.taxProfileStatus === "REJECTED" ? "bad" : "warning"}>
                    Tax profile · {partnerOpsLabel(partner.taxProfileStatus ?? "MISSING")}
                  </PartnerOpsBadge>
                </header>
                <PartnerOpsFacts items={[
                  ["Commission rate", `${partner.commissionPercent}%`],
                  ["Withholding", partner.withholdingRate == null ? "—" : `${partner.withholdingRate}%`],
                  ["Accrued", partnerOpsMoney(partner.accruedAmount, partner.currency)],
                  ["Reserved", partnerOpsMoney(partner.reservedAmount, partner.currency)],
                ]} />
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={`/tenants/${partner.partnerTenantId}`} className={partnerOpsButton}>Open partner <ArrowUpRight size={15} aria-hidden="true" /></Link>
                  {canFinance && <>
                    <button type="button" className={partnerOpsButton} onClick={() => open({ kind: "partner", name: "rate", partner })}><Settings2 size={15} aria-hidden="true" /> Edit rate</button>
                    {partner.taxProfileStatus && <button type="button" className={partnerOpsButton} onClick={() => open({ kind: "partner", name: "tax", partner })}>Review tax profile</button>}
                    {partner.taxProfileStatus === "VERIFIED" && partner.accruedAmount > 0 && <button type="button" className={partnerOpsPrimary} onClick={() => open({ kind: "partner", name: "generate", partner })}>Generate draft</button>}
                  </>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && panel === "settlements" && (
        <section aria-label="Settlement batches">
          {settlements.length === 0 && <PartnerOpsEmpty>{normalized || stage ? "No settlement batches match your filters." : "No settlement batches yet."}</PartnerOpsEmpty>}
          <ul className="grid gap-4">
            {settlements.map((entry) => (
              <li key={entry.id} className="nx-surface min-w-0 p-4 sm:p-5">
                <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="break-words font-semibold text-[var(--nx-text)]">{entry.partnerName}</h2>
                    <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">{partnerOpsDate(entry.periodStart)} – {partnerOpsDate(entry.periodEnd)} · {entry.taxDocumentNumber}</p>
                  </div>
                  <PartnerOpsBadge tone={stages[entry.status].tone}>{stages[entry.status].label}</PartnerOpsBadge>
                </header>
                <PartnerOpsFacts items={[
                  ["Gross", partnerOpsMoney(entry.grossAmount, entry.currency)],
                  ["Withheld", `${partnerOpsMoney(entry.taxWithheldAmount, entry.currency)} · ${entry.withholdingRate}%`],
                  ["Net payout", partnerOpsMoney(entry.netAmount, entry.currency)],
                  ["Paid", entry.paidAmount == null ? "—" : partnerOpsMoney(entry.paidAmount, entry.currency)],
                  ["Earnings", entry.commissionCount],
                  ...(entry.discrepancyAmount ? [["Difference", partnerOpsMoney(entry.discrepancyAmount, entry.currency)] as const] : []),
                ]} />
                {entry.payoutRef && <p className="mt-3 break-words text-sm text-[var(--nx-muted)]">Payout reference · {entry.payoutRef}</p>}
                {entry.reconciliationNote && <p className="mt-2 break-words text-sm text-[var(--nx-muted)]">{entry.reconciliationNote}</p>}
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button type="button" className={partnerOpsButton} onClick={() => void downloadTaxDocument(entry)}><Download size={16} aria-hidden="true" /> Tax document</button>
                  {canFinance && actionsForStatus(entry.status).map((name) => (
                    <button key={name} type="button" className={partnerOpsButton} onClick={() => open({ kind: "settlement", name, settlement: entry })}>{settlementActions[name].title}</button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {action && (
        <PartnerOpsDialog title={title} details={action.kind === "partner" ? action.partner.name : action.settlement.partnerName}
          error={actionError} busy={busy} onClose={dismissAction}>
          <form onSubmit={submit} className="space-y-4">
            {action.kind === "partner" && (action.name === "generate" ? <>
              <p className="text-sm leading-6 text-[var(--nx-muted)]">The draft reserves eligible unpaid earnings in this period.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <PartnerOpsField label="Start date"><input type="date" name="start" required defaultValue={period.start} className={partnerOpsField} /></PartnerOpsField>
                <PartnerOpsField label="End date"><input type="date" name="end" required defaultValue={period.end} className={partnerOpsField} /></PartnerOpsField>
              </div>
            </> : <PartnerOpsField label={action.name === "rate" ? "Commission percentage" : "Withholding percentage"}>
              <input type="number" name="percent" required min={0} max={100} step="0.01" defaultValue={action.name === "rate" ? action.partner.commissionPercent : action.partner.withholdingRate ?? 0} className={partnerOpsField} />
            </PartnerOpsField>)}
            {action.kind === "settlement" && <>
              <PartnerOpsFacts items={[
                ["Period start", partnerOpsDate(action.settlement.periodStart)], ["Period end", partnerOpsDate(action.settlement.periodEnd)],
                ["Net payout", partnerOpsMoney(action.settlement.netAmount, action.settlement.currency)],
              ]} />
              {action.name === "approve" && <p className="text-sm leading-6 text-[var(--nx-muted)]">Approval makes this batch eligible for manual payout.</p>}
              {action.name === "dispatch" && <p className="text-sm leading-6 text-[var(--nx-muted)]">Sets the batch to Processing. Send the bank transfer separately and record its reference after payment.</p>}
              {action.name === "paid" && <>
                <PartnerOpsField label="Bank transfer reference"><input name="payoutRef" required minLength={3} maxLength={120} className={partnerOpsField} /></PartnerOpsField>
                <PartnerOpsField label={`Paid amount (${action.settlement.currency})`}>
                  <input type="number" name="paidAmount" required min={0} step="0.01" defaultValue={(action.settlement.netAmount / 100).toFixed(2)} className={partnerOpsField} />
                </PartnerOpsField>
              </>}
              {(action.name === "cancel" || action.name === "reconcile") && (
                <PartnerOpsField label={action.name === "cancel" ? "Cancellation reason" : "Reconciliation note"}>
                  <textarea name="note" rows={3} required={action.name === "cancel"} maxLength={1000} className={`${partnerOpsField} py-2`} />
                </PartnerOpsField>
              )}
            </>}
            <footer className="flex flex-wrap justify-end gap-2.5 border-t border-[var(--nx-border)] pt-4">
              <button type="button" onClick={dismissAction} disabled={busy} className={partnerOpsButton}>{uncertain ? "Refresh and close" : "Close"}</button>
              <button type="submit" disabled={busy || uncertain} className={partnerOpsPrimary}>{busy ? "Saving…" : title}</button>
            </footer>
          </form>
        </PartnerOpsDialog>
      )}
    </DashboardShell>
  );
}

function actionsForStatus(status: Settlement["status"]): SettlementAction[] {
  switch (status) {
    case "DRAFT": return ["approve", "cancel"];
    case "APPROVED": return ["dispatch", "cancel"];
    case "PROCESSING": return ["paid", "cancel"];
    case "PAID": return ["reconcile"];
    default: return [];
  }
}
