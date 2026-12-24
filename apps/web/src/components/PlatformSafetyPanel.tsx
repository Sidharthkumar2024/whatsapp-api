"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiClientError } from "../lib/api";

interface PanelApi { get<T>(path: string): Promise<T>; post<T>(path: string, body?: unknown): Promise<T> }
type Stage = "NONE" | "WARN" | "THROTTLE" | "BLOCK" | "SUSPEND";
interface Escalation { id: string; tenantId: string; stage: Stage; reason: string; pendingSuspendConfirmation: boolean; autoManaged: boolean; stageChangedAt: string; tenant: { id: string; name: string; status: string } }
interface WalletRun { scanned: number; clean: number; drifted: number; drifts: Array<{ walletId: string; tenantId: string; driftFromLedger: number }> }
const STAGE: Record<Stage, [string, string]> = {
  NONE: ["No limit", "neutral"], WARN: ["Watching", "info"], THROTTLE: ["Sending slowed", "warning"], BLOCK: ["Campaigns stopped", "danger"], SUSPEND: ["Suspended", "danger"],
};
const button = "nx-workspace-button min-h-10 rounded-xl px-3 text-sm";
const card = "rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5";
const message = (error: unknown, fallback: string) => error instanceof ApiClientError ? error.message : fallback;

/** Accounts held back by the safety ladder, and the wallet-to-ledger check. */
export function PlatformSafetyPanel({ api, isCurrent, canManage, canCheckWallets }: { api: PanelApi; isCurrent: () => boolean; canManage: boolean; canCheckWallets: boolean }) {
  const [rows, setRows] = useState<Escalation[] | null>(null);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [wallets, setWallets] = useState<{ ranAt: string; result: WalletRun } | null>(null);
  const load = useCallback(async () => {
    try {
      const [accounts, last] = await Promise.all([
        api.get<Escalation[]>("/api/v1/admin/compliance-escalations"),
        api.get<{ ranAt: string; result: WalletRun } | null>("/api/v1/admin/wallet-reconciliation/last-run").catch(() => null),
      ]);
      if (!isCurrent()) return;
      setRows(accounts); setError(""); if (last) setWallets(last);
    } catch (reason) { if (isCurrent()) setError(message(reason, "Accounts under a safety limit could not be loaded.")); }
  }, [api, isCurrent]);
  useEffect(() => { void load(); }, [load]);

  async function act(row: Escalation, kind: "confirm-suspend" | "clear") {
    if (busy || !canManage || !isCurrent()) return;
    const question = kind === "clear" ? `Remove the safety limit from ${row.tenant.name}? They can send at their normal speed again.`
      : `Suspend ${row.tenant.name}? Everyone in this account will be signed out and stop sending.`;
    if (!window.confirm(question)) return;
    setBusy(row.tenantId); setError(""); setNotice("");
    try {
      await api.post(`/api/v1/admin/compliance-escalations/${encodeURIComponent(row.tenantId)}/${kind}`, {});
      if (!isCurrent()) return;
      setNotice(kind === "clear" ? `Limit removed from ${row.tenant.name}.` : `${row.tenant.name} is suspended.`);
      await load();
    } catch (reason) { if (isCurrent()) setError(message(reason, "The change was not saved.")); }
    finally { if (isCurrent()) setBusy(null); }
  }
  async function checkWallets() {
    if (busy || !canCheckWallets || !isCurrent()) return;
    setBusy("wallets"); setError("");
    try { const result = await api.post<WalletRun>("/api/v1/admin/wallet-reconciliation/run", {}); if (isCurrent()) setWallets({ ranAt: new Date().toISOString(), result }); }
    catch (reason) { if (isCurrent()) setError(message(reason, "Wallets could not be checked.")); }
    finally { if (isCurrent()) setBusy(null); }
  }

  return <div className="mb-6 space-y-4">
    {error && <p role="alert" className="nx-status-danger rounded-xl border p-3 text-sm">{error}</p>}
    {notice && <p role="status" className="nx-status-success rounded-xl border p-3 text-sm">{notice}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section aria-labelledby="safety-accounts-heading" className={card}>
        <h2 id="safety-accounts-heading" className="font-semibold text-[var(--nx-text)]">Accounts under a safety limit</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Risky sending slows or stops an account on its own. Suspending always needs you.</p>
        {rows === null ? !error && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading accounts…</p>
          : !rows.length ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No account is limited right now.</p>
            : <ul className="mt-3 divide-y divide-[var(--nx-border)]">{rows.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0"><p className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--nx-text)]"><a className="break-words hover:underline" href={`/tenants/${encodeURIComponent(row.tenantId)}`}>{row.tenant.name}</a><span className={`nx-status-${STAGE[row.stage][1]} rounded-full px-2 py-0.5 text-xs`}>{STAGE[row.stage][0]}</span></p>
                <p className="mt-1 break-words text-xs text-[var(--nx-muted)]">{row.pendingSuspendConfirmation ? "Waiting for you to suspend or clear. " : ""}{row.reason || "No reason recorded."}{row.autoManaged ? "" : " Set by hand."}</p></div>
              <div className="flex flex-wrap gap-2">
                {row.pendingSuspendConfirmation && <button type="button" className={`${button} nx-button-danger`} disabled={!canManage || Boolean(busy)} onClick={() => void act(row, "confirm-suspend")}>Suspend account</button>}
                {row.stage !== "SUSPEND" && <button type="button" className={button} disabled={!canManage || Boolean(busy)} onClick={() => void act(row, "clear")}>{busy === row.tenantId ? "Saving…" : "Remove limit"}</button>}
              </div>
            </li>)}</ul>}
      </section>
      <section aria-labelledby="wallet-check-heading" className={card}>
        <h2 id="wallet-check-heading" className="font-semibold text-[var(--nx-text)]">Wallet check</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Compares every wallet balance with its transactions. It never changes a balance.</p>
        <p role="status" className="mt-3 text-sm text-[var(--nx-text)]">{!wallets ? "Not checked yet." : wallets.result.drifted ? `${wallets.result.drifted} of ${wallets.result.scanned} wallets do not match.` : `All ${wallets.result.scanned} wallets match.`}</p>
        {wallets && <p className="mt-1 text-xs text-[var(--nx-muted)]">Last checked {new Date(wallets.ranAt).toLocaleString()}</p>}
        {Boolean(wallets?.result.drifts.length) && <ul className="mt-2 space-y-1 text-xs">{wallets!.result.drifts.slice(0, 5).map(drift => <li key={drift.walletId}><a className="underline" href={`/tenants/${encodeURIComponent(drift.tenantId)}`}>Open account</a> · off by ₹{(Math.abs(drift.driftFromLedger) / 100).toFixed(2)}</li>)}</ul>}
        <button type="button" className={`${button} mt-3`} disabled={!canCheckWallets || Boolean(busy)} onClick={() => void checkWallets()}>{busy === "wallets" ? "Checking…" : "Check wallets now"}</button>
      </section>
    </div>
  </div>;
}
