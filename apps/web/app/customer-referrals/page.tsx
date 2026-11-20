"use client";

import { ArrowUpRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import {
  PartnerOpsBadge, PartnerOpsDialog, PartnerOpsEmpty, PartnerOpsFacts, PartnerOpsFeedback,
  PartnerOpsField, PartnerOpsHeader, partnerOpsButton, partnerOpsDate, partnerOpsField, partnerOpsLabel, partnerOpsMoney, partnerOpsPrimary,
} from "../../src/components/PartnerOperationsUI";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

type Totals = Record<string, { accrued: number; paid: number; void: number }>;
interface Referrer { tenantId: string; name: string; status: string | null; referred: number; totals: Totals }
interface Earning {
  id: string; referredTenantId: string; amount: number; currency: string; commissionPercent: number; commissionAmount: number;
  status: string; payoutMethod: string | null; payoutRef: string | null; paidAt: string | null; voidReason: string | null; createdAt: string;
}
type Action = { kind: "pay"; currency: string; method: "WALLET_CREDIT" | "BANK" } | { kind: "void"; earning: Earning };
const endpoint = "/api/v1/admin/customer-referrals";

export default function CustomerReferralsAdminPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [rows, setRows] = useState<Referrer[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [earnings, setEarnings] = useState<{ tenantId: string; entries?: Earning[]; error?: string } | null>(null);
  const [earningsRevision, setEarningsRevision] = useState(0);
  const [action, setAction] = useState<Action | null>(null);
  const [search, setSearch] = useState("");
  const [outstanding, setOutstanding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState("");
  const writeLock = useRef(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const userId = user?.id;
  const role = user?.platformRole ?? "OWNER";
  const canFinance = role === "OWNER" || role === "FINANCE";

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await api.get<Referrer[]>(endpoint, { signal });
      if (!signal?.aborted) { setRows(data); setError(""); }
    } catch (caught) {
      if (!signal?.aborted) setError(caught instanceof ApiClientError ? caught.message : "Unable to load customer referrals.");
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const abort = new AbortController();
    void refresh(abort.signal);
    return () => abort.abort();
  }, [userId, refresh]);

  useEffect(() => {
    if (!openId) return;
    const abort = new AbortController();
    void api.get<Earning[]>(`${endpoint}/${openId}/earnings`, { signal: abort.signal })
      .then((entries) => { if (!abort.signal.aborted) setEarnings({ tenantId: openId, entries }); })
      .catch((caught: unknown) => {
        if (!abort.signal.aborted) setEarnings({ tenantId: openId, error: caught instanceof ApiClientError ? caught.message : "Unable to load earnings." });
      });
    return () => abort.abort();
  }, [openId, earningsRevision]);

  useEffect(() => {
    if (openId) detailHeading.current?.focus();
  }, [openId]);

  const selected = rows?.find((row) => row.tenantId === openId);
  const details = earnings?.tenantId === openId ? earnings : null;
  const query = search.trim().toLowerCase();
  const filtered = rows?.filter((row) => (!query || row.name.toLowerCase().includes(query))
    && (!outstanding || Object.values(row.totals).some((total) => total.accrued > 0)));

  function review(next: Action) {
    setActionError("");
    setUncertain(false);
    setNotice("");
    setAction(next);
  }

  function dismissAction() {
    setAction(null);
    if (uncertain) {
      void refresh();
      setEarningsRevision((value) => value + 1);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !selected || !canFinance || uncertain || writeLock.current) return;
    const form = new FormData(event.currentTarget);
    const session = captureBrowserSession();
    writeLock.current = true;
    setBusy(true);
    setActionError("");
    try {
      if (action.kind === "pay") {
        const payoutRef = String(form.get("payoutRef") ?? "").trim();
        if (action.method === "BANK" && !payoutRef) {
          setActionError("Enter the transfer reference.");
          return;
        }
        const result = await api.post<{ paid: number; total: number }>(`${endpoint}/${selected.tenantId}/pay`, {
          currency: action.currency, method: action.method, payoutRef: action.method === "BANK" ? payoutRef : undefined,
        });
        if (!browserSessionIsCurrent(session)) return;
        setNotice(`Recorded ${partnerOpsMoney(result.total, action.currency)} across ${result.paid} ${result.paid === 1 ? "earning" : "earnings"}.`);
      } else {
        const reason = String(form.get("reason") ?? "").trim();
        if (reason.length < 3) { setActionError("Enter a cancellation reason."); return; }
        await api.post(`${endpoint}/earnings/${action.earning.id}/void`, { reason });
        if (!browserSessionIsCurrent(session)) return;
        setNotice("Earning cancelled.");
      }
      setAction(null);
      await refresh();
      setEarningsRevision((value) => value + 1);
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

  if (loading || !user) return <p className="p-8 text-sm text-[var(--nx-muted)]">Loading customer referrals…</p>;

  const actionTitle = action?.kind === "void" ? "Cancel earning" : action?.method === "BANK" ? "Record bank payout" : "Credit WhatsApp wallet";
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <PartnerOpsHeader title="Customer referrals" description="Review referral earnings and record payouts. INR earnings can be credited to a WhatsApp wallet.">
        {!canFinance && <PartnerOpsBadge>Read-only access</PartnerOpsBadge>}
      </PartnerOpsHeader>
      <PartnerOpsFeedback error={error} message={notice} />
      {error && <button type="button" onClick={() => void refresh()} className={`${partnerOpsButton} mb-4`}>Retry</button>}
      <section className="nx-surface mb-5 flex flex-wrap items-end gap-4 p-4 sm:p-5" aria-label="Referrer filters">
        <div className="min-w-[12rem] flex-1">
          <PartnerOpsField label="Search businesses">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Business name" className={partnerOpsField} />
          </PartnerOpsField>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--nx-text)]">
          <input type="checkbox" checked={outstanding} onChange={(event) => setOutstanding(event.target.checked)} className="h-4 w-4 accent-emerald-700" />
          Unpaid earnings only
        </label>
      </section>

      {!rows && !error && <PartnerOpsEmpty>Loading referrers…</PartnerOpsEmpty>}
      {filtered?.length === 0 && <PartnerOpsEmpty>{query || outstanding ? "No businesses match your filters." : "No referral earnings yet."}</PartnerOpsEmpty>}
      {filtered && filtered.length > 0 && (
        <ul className="grid gap-4 xl:grid-cols-2">
          {filtered.map((row) => (
            <li key={row.tenantId} className="nx-surface min-w-0 p-4 sm:p-5">
              <header className="mb-4 flex flex-wrap justify-between gap-3">
                <h2 className="min-w-0 break-words font-semibold text-[var(--nx-text)]">{row.name}</h2>
                {row.status && row.status !== "ACTIVE" && <PartnerOpsBadge tone="warning">{partnerOpsLabel(row.status)}</PartnerOpsBadge>}
              </header>
              <PartnerOpsFacts items={[
                ["Referred", row.referred],
                ["Unpaid", Object.entries(row.totals).map(([currency, total]) => partnerOpsMoney(total.accrued, currency)).join(" · ") || "—"],
                ["Paid", Object.entries(row.totals).map(([currency, total]) => partnerOpsMoney(total.paid, currency)).join(" · ") || "—"],
              ]} />
              <button type="button" aria-pressed={openId === row.tenantId} onClick={() => setOpenId((previous) => previous === row.tenantId ? "" : row.tenantId)} className={`${partnerOpsButton} mt-4`}>
                Review earnings <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <section className="nx-surface mt-6 p-4 sm:p-6" aria-labelledby="referral-earnings">
          <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="referral-earnings" ref={detailHeading} tabIndex={-1} className="break-words text-lg font-semibold text-[var(--nx-text)]">{selected.name} earnings</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">Referral earnings, payout references and cancellation reasons.</p>
            </div>
            <Link href={`/tenants/${selected.tenantId}`} className={partnerOpsButton}>Open customer <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </header>

          {canFinance && <div className="mb-5 grid gap-3 lg:grid-cols-2">
            {Object.entries(selected.totals).filter(([, total]) => total.accrued > 0).map(([currency, total]) => (
              <div key={currency} className="rounded-xl border border-[var(--nx-border)] p-4">
                <p className="font-semibold text-[var(--nx-text)]">{partnerOpsMoney(total.accrued, currency)} unpaid</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {currency === "INR" && <button type="button" onClick={() => review({ kind: "pay", currency, method: "WALLET_CREDIT" })} className={partnerOpsButton}>Credit wallet</button>}
                  <button type="button" onClick={() => review({ kind: "pay", currency, method: "BANK" })} className={partnerOpsButton}>Record bank transfer</button>
                </div>
              </div>
            ))}
          </div>}

          {!details && <PartnerOpsEmpty>Loading earnings…</PartnerOpsEmpty>}
          {details?.error && <>
            <PartnerOpsFeedback error={details.error} />
            <button type="button" className={partnerOpsButton} onClick={() => { setEarnings(null); setEarningsRevision((value) => value + 1); }}>Retry earnings</button>
          </>}
          {details?.entries?.length === 0 && <PartnerOpsEmpty>No earnings for this customer.</PartnerOpsEmpty>}
          <ul className="divide-y divide-[var(--nx-border)]">
            {details?.entries?.map((entry) => (
              <li key={entry.id} className="py-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-[var(--nx-muted)]">{partnerOpsDate(entry.createdAt)}</span>
                  <PartnerOpsBadge tone={entry.status === "PAID" ? "good" : entry.status === "VOID" ? "bad" : "warning"}>
                    {entry.status === "PAID" ? "Paid" : entry.status === "VOID" ? "Cancelled" : "Unpaid"}
                  </PartnerOpsBadge>
                </div>
                <PartnerOpsFacts items={[
                  ["Customer payment", partnerOpsMoney(entry.amount, entry.currency)],
                  ["Referral earning", `${partnerOpsMoney(entry.commissionAmount, entry.currency)} · ${entry.commissionPercent}%`],
                  ...(entry.status === "PAID" ? [["Payout", entry.payoutMethod === "WALLET_CREDIT" ? "WhatsApp wallet" : entry.payoutRef || "Bank transfer"] as const, ["Paid on", partnerOpsDate(entry.paidAt)] as const] : []),
                  ...(entry.status === "VOID" && entry.voidReason ? [["Cancellation reason", entry.voidReason] as const] : []),
                ]} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/tenants/${entry.referredTenantId}`} className={partnerOpsButton}>Referred customer <ArrowUpRight size={16} aria-hidden="true" /></Link>
                  {canFinance && entry.status === "ACCRUED" && <button type="button" onClick={() => review({ kind: "void", earning: entry })} className={partnerOpsButton}>Cancel earning</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {action && selected && (
        <PartnerOpsDialog title={actionTitle} details={selected.name} error={actionError} busy={busy} onClose={dismissAction}>
          <form onSubmit={submit} className="space-y-4">
            {action.kind === "pay" ? <>
              <p className="text-sm font-semibold">{partnerOpsMoney(selected.totals[action.currency]?.accrued ?? 0, action.currency)} currently unpaid</p>
              <p className="text-sm leading-6 text-[var(--nx-muted)]">{action.method === "BANK" ? "Record the transfer after sending it through your bank. This step updates the unpaid earnings." : "Credit all unpaid INR earnings to this customer’s WhatsApp wallet."}</p>
              {action.method === "BANK" && <PartnerOpsField label="Bank transfer reference">
                <input name="payoutRef" required maxLength={120} className={partnerOpsField} />
              </PartnerOpsField>}
            </> : <>
              <p className="text-sm font-semibold">{partnerOpsMoney(action.earning.commissionAmount, action.earning.currency)} unpaid earning</p>
              <PartnerOpsField label="Cancellation reason"><textarea name="reason" required minLength={3} maxLength={300} rows={3} className={`${partnerOpsField} py-2`} /></PartnerOpsField>
            </>}
            <footer className="flex flex-wrap justify-end gap-2.5 border-t border-[var(--nx-border)] pt-4">
              <button type="button" onClick={dismissAction} disabled={busy} className={partnerOpsButton}>{uncertain ? "Refresh and close" : "Close"}</button>
              <button type="submit" disabled={busy || uncertain} className={partnerOpsPrimary}>{busy ? "Saving…" : actionTitle}</button>
            </footer>
          </form>
        </PartnerOpsDialog>
      )}
    </DashboardShell>
  );
}
