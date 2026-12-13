"use client";

import type { AuthUserPublic } from "@nexaflow/shared";
import {
  ArrowDownLeft, ArrowDownUp, ArrowUpRight, Building2, ChevronLeft,
  ChevronRight, CircleDollarSign, Search, Settings2, Smartphone, Sparkles, WalletCards,
} from "lucide-react";
import { useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { PlatformWalletActionDialog, type WalletAction } from "./PlatformWalletActionDialog";
import type { PageResult, Wallet, WalletListResponse, WalletRow, WalletTransaction, WalletType } from "./walletTypes";

const directorySize = 10;
const ledgerSize = 15;
const tenantTypes: Record<string, string> = {
  DIRECT: "Direct customer",
  BUSINESS: "Partner customer",
  WHITE_LABEL: "Partner workspace",
};

const walletOptions = [
  { type: "WHATSAPP_USAGE", label: "WhatsApp usage", Icon: Smartphone },
  { type: "AI_CREDIT", label: "AI credits", Icon: Sparkles },
  { type: "PARTNER_CREDIT", label: "Partner credits", Icon: WalletCards },
] as const;

const options = [
  { action: "adjust", label: "Adjust balance", Icon: CircleDollarSign },
  { action: "transfer", label: "Transfer credits", Icon: ArrowDownUp },
  { action: "settings", label: "Wallet settings", Icon: Settings2 },
] as const;

const credits = new Intl.NumberFormat("en-IN");
const transactionDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function moneyStatus(status: Wallet["status"] | undefined) {
  if (status === "ACTIVE") return "Active";
  if (status === "SUSPENDED") return "Suspended";
  return "No entries";
}

function walletOf(row: WalletRow, type: WalletType) {
  return row.wallets?.find((wallet) => wallet.type === type)
    ?? (row.wallet.type === type ? row.wallet : undefined);
}

type Result<T> = { key: string } & ({ data: T; error?: never } | { error: string; data?: never });

interface WalletPageProps {
  user: AuthUserPublic;
  features: Record<string, boolean> | null;
  signOut: () => void;
}

export function PlatformWallets({ user, features, signOut }: WalletPageProps) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result<WalletListResponse> | null>(null);
  const [tenantId, setTenantId] = useState("");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const key = `${user.id}:${page}:${search}`;
  const current = result?.key === key ? result : undefined;
  const rows = current?.data?.items;
  const selected = rows?.find((row) => row.tenant.id === tenantId) ?? rows?.[0];
  const canManage = user.platformRole == null || user.platformRole === "OWNER" || user.platformRole === "FINANCE";

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ page: String(page), limit: String(directorySize) });
    if (search) query.set("search", search);
    void api.get<WalletListResponse>(`/api/v1/wallets?${query}`, { signal: abort.signal })
      .then((data) => { if (!abort.signal.aborted) setResult({ key, data }); })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) {
          setResult({ key, error: error instanceof ApiClientError ? error.message : "Could not load wallets." });
        }
      });
    return () => abort.abort();
  }, [page, search, key, revision]);

  function applied(message: string) {
    setNotice(message);
    setRevision((previous) => previous + 1);
  }

  function recheck() {
    setNotice("");
    setRevision((previous) => previous + 1);
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)] sm:text-3xl">Wallets &amp; transactions</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Review workspace credits, wallet settings and transaction history.</p>
        </div>
        {!canManage && <span className="rounded-full border border-[var(--nx-border)] px-3 py-1.5 text-sm text-[var(--nx-muted)]">Read-only access</span>}
      </header>
      {notice && <p role="status" className="mb-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[17rem_minmax(0,1fr)] 2xl:grid-cols-[19rem_minmax(0,1fr)]">
        <aside className="nx-surface min-w-0" aria-label="Wallet workspaces">
          <div className="space-y-3 border-b border-[var(--nx-border)] p-4 sm:p-5">
            <h2 className="font-semibold text-[var(--nx-text)]">Workspaces</h2>
            <form role="search" aria-label="Find a workspace" className="flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              setPage(1);
              setSearch(searchInput.trim());
              setNotice("");
            }}>
              <input type="search" aria-label="Workspace name" value={searchInput} maxLength={120}
                onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by name"
                className="nx-workspace-field min-h-10 w-full min-w-0" />
              <button type="submit" aria-label="Search workspaces" className="nx-workspace-button min-h-10 min-w-10">
                <Search size={16} aria-hidden="true" />
              </button>
            </form>
            {search && <button type="button" className="nx-workspace-button min-h-9" onClick={() => {
              setSearchInput("");
              setSearch("");
              setPage(1);
            }}>Clear search</button>}
          </div>
          {!current && <p role="status" className="p-5 text-sm text-[var(--nx-muted)]">Loading workspaces…</p>}
          {current?.error && <LoadError message={current.error} retry={() => setRevision((value) => value + 1)} />}
          {rows?.length === 0 && <p className="p-5 text-sm text-[var(--nx-muted)]">{search ? "No matching workspaces." : "No workspaces found."}</p>}
          {rows && rows.length > 0 && (
            <ul className="max-h-56 space-y-1 overflow-y-auto p-2.5 xl:max-h-none xl:overflow-visible">
              {rows.map((row) => {
                const active = row.tenant.id === selected?.tenant.id;
                return (
                  <li key={row.tenant.id}>
                    <button type="button" aria-pressed={active} onClick={() => {
                      setTenantId(row.tenant.id);
                      setNotice("");
                    }} className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b8560] ${active ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]" : "border-transparent hover:bg-[var(--nx-surface-raised)]"}`}>
                      <Building2 size={17} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-semibold text-[var(--nx-text)]">{row.tenant.name}</span>
                        <span className="mt-0.5 block text-xs text-[var(--nx-muted)]">{tenantTypes[row.tenant.type] ?? row.tenant.type}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {current?.data && <Pagination pagination={current.data.pagination} onChange={setPage} label="Workspaces" />}
        </aside>
        {selected && <WalletDetails key={selected.tenant.id} row={selected} revision={revision} canManage={canManage} onApplied={applied} onRecheck={recheck} />}
      </div>
    </DashboardShell>
  );
}

function WalletDetails({ row, revision, canManage, onApplied, onRecheck }: {
  row: WalletRow;
  revision: number;
  canManage: boolean;
  onApplied: (message: string) => void;
  onRecheck: () => void;
}) {
  const [type, setType] = useState<WalletType>("WHATSAPP_USAGE");
  const [action, setAction] = useState<WalletAction | null>(null);
  const option = walletOptions.find((entry) => entry.type === type) ?? walletOptions[0];
  const wallet = walletOf(row, type);
  const showPartner = row.tenant.type === "WHITE_LABEL" || Boolean(walletOf(row, "PARTNER_CREDIT"));
  const summary = [
    { label: "Balance", value: credits.format(wallet?.balanceCredits ?? 0) },
    { label: "Reserved", value: credits.format(wallet?.reservedCredits ?? 0) },
    { label: "Credit limit", value: credits.format(wallet?.creditLimit ?? 0) },
    { label: "Low-balance alert", value: credits.format(wallet?.lowBalanceThreshold ?? 100) },
  ];
  return (
    <div className="min-w-0 space-y-6">
      <section className="nx-surface p-4 sm:p-6" aria-label="Workspace wallet balances">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="break-words text-xl font-semibold text-[var(--nx-text)]">{row.tenant.name}</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">{tenantTypes[row.tenant.type] ?? row.tenant.type}</p>
          </div>
          {wallet && (
            <span className="rounded-full border border-[var(--nx-border)] px-3 py-1 text-sm font-medium text-[var(--nx-text)]">
              {wallet.billingMode === "POSTPAID" ? "Postpaid" : "Prepaid"} · {moneyStatus(wallet.status)}
            </span>
          )}
        </header>
        <div role="group" aria-label="Wallet type" className={`grid gap-2 sm:gap-3 ${showPartner ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          {walletOptions.filter((entry) => showPartner || entry.type !== "PARTNER_CREDIT").map(({ type: itemType, label, Icon }) => {
            const item = walletOf(row, itemType);
            return (
              <button key={itemType} type="button" aria-pressed={type === itemType} onClick={() => setType(itemType)}
                className={`flex min-h-14 min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b8560] ${type === itemType ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]" : "border-[var(--nx-border)] hover:bg-[var(--nx-surface-raised)]"}`}>
                <Icon size={18} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--nx-text)]">{label}</span>
                  <span className="block break-all text-xs tabular-nums text-[var(--nx-muted)]">{credits.format(item?.balanceCredits ?? 0)} credits</span>
                </span>
              </button>
            );
          })}
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {summary.map(({ label, value }) => (
            <div key={label} className="min-w-0 rounded-xl bg-[var(--nx-surface-raised)] p-3 sm:p-4">
              <dt className="text-xs font-medium text-[var(--nx-muted)]">{label}</dt>
              <dd className="mt-2 break-all text-xl font-semibold tabular-nums text-[var(--nx-text)]">{value}</dd>
            </div>
          ))}
        </dl>
        {canManage && <div className="mt-5 flex flex-wrap gap-2.5 border-t border-[var(--nx-border)] pt-5">
          {options.map(({ action: key, label, Icon }) => (
            <button key={key} type="button" onClick={() => setAction(key)} className="nx-workspace-button min-h-10 gap-2 px-3">
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>}
      </section>
      <WalletLedger key={type} tenantId={row.tenant.id} type={type} label={option.label} revision={revision} />
      {action && <PlatformWalletActionDialog
        key={`${type}:${action}`}
        action={action} tenant={row.tenant} wallet={wallet} type={type} label={option.label}
        onClose={() => setAction(null)}
        onRecheck={() => { setAction(null); onRecheck(); }}
        onSuccess={(message) => { setAction(null); onApplied(message); }}
      />}
    </div>
  );
}

function WalletLedger({ tenantId, type, label, revision }: { tenantId: string; type: WalletType; label: string; revision: number }) {
  const [direction, setDirection] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<PageResult<WalletTransaction>> | null>(null);
  const key = `${page}:${direction}:${revision}`;
  const current = result?.key === key ? result : undefined;
  const transactions = current?.data?.items;

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ page: String(page), limit: String(ledgerSize), walletType: type });
    if (direction) query.set("direction", direction);
    void api.get<PageResult<WalletTransaction>>(`/api/v1/wallets/${tenantId}/transactions?${query}`, { signal: abort.signal })
      .then((data) => { if (!abort.signal.aborted) setResult({ key, data }); })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) {
          setResult({ key, error: error instanceof ApiClientError ? error.message : "Could not load transactions." });
        }
      });
    return () => abort.abort();
  }, [attempt, direction, key, page, tenantId, type]);

  return (
    <section className="nx-surface min-w-0" aria-label={`${label} transactions`}>
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--nx-border)] px-4 py-4 sm:px-6">
        <div>
          <h2 className="text-base font-semibold text-[var(--nx-text)]">Transactions</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{label} ledger · amounts in credits</p>
        </div>
        <div className="grid gap-1 text-xs font-medium text-[var(--nx-muted)]">
          <label htmlFor="platform-wallet-ledger-direction">Direction</label>
          <select id="platform-wallet-ledger-direction" value={direction} onChange={(event) => { setDirection(event.target.value); setPage(1); }} className="nx-workspace-field min-h-10">
            <option value="">All transactions</option>
            <option value="CREDIT">Credits</option>
            <option value="DEBIT">Debits</option>
          </select>
        </div>
      </header>
      {!current && <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading transactions…</p>}
      {current?.error && <LoadError message={current.error} retry={() => setAttempt((value) => value + 1)} />}
      {transactions?.length === 0 && (
        <p className="p-6 text-sm text-[var(--nx-muted)]">{direction ? "No transactions match this direction." : "This wallet has no transactions yet."}</p>
      )}
      {transactions && transactions.length > 0 && (
        <>
          <table className="hidden w-full table-fixed text-left text-sm lg:table">
            <caption className="sr-only">{label} ledger</caption>
            <thead className="bg-[var(--nx-surface-raised)] text-xs text-[var(--nx-muted)]">
              <tr>
                <th scope="col" className="w-[32%] px-5 py-3">Transaction</th>
                <th scope="col" className="w-[16%] px-3 py-3 text-right">Amount</th>
                <th scope="col" className="w-[17%] px-3 py-3 text-right">Balance</th>
                <th scope="col" className="px-5 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {transactions.map((transaction) => (
                <tr key={transaction.id} className="align-top">
                  <td className="px-5 py-4"><TransactionName transaction={transaction} /></td>
                  <td className="break-all px-3 py-4 text-right"><CreditAmount transaction={transaction} /></td>
                  <td className="break-all px-3 py-4 text-right tabular-nums text-[var(--nx-text)]">{credits.format(transaction.balanceAfterCredits)}</td>
                  <td className="break-words px-5 py-4 text-[var(--nx-muted)]">{transaction.reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-[var(--nx-border)] lg:hidden">
            {transactions.map((transaction) => (
              <li key={transaction.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <TransactionName transaction={transaction} />
                  <CreditAmount transaction={transaction} />
                </div>
                <p className="mt-2 break-words text-sm text-[var(--nx-muted)]">{transaction.reason}</p>
                <p className="mt-1 text-xs text-[var(--nx-muted)]">Balance after {credits.format(transaction.balanceAfterCredits)} credits</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {current?.data && <Pagination pagination={current.data.pagination} onChange={setPage} label="Transactions" />}
    </section>
  );
}

function TransactionName({ transaction }: { transaction: WalletTransaction }) {
  const Icon = transaction.direction === "CREDIT" ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--nx-muted)]" />
      <div className="min-w-0">
        <p className="break-words text-sm font-medium text-[var(--nx-text)]">{transaction.type.toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())}</p>
        <time dateTime={transaction.createdAt} className="mt-1 block text-xs text-[var(--nx-muted)]">{transactionDate.format(new Date(transaction.createdAt))}</time>
        {transaction.counterpartyWallet && <p className="mt-1 break-words text-xs text-[var(--nx-muted)]">{transaction.counterpartyWallet.tenant.name}</p>}
      </div>
    </div>
  );
}

function CreditAmount({ transaction }: { transaction: WalletTransaction }) {
  const credit = transaction.direction === "CREDIT";
  return <span className={`text-sm font-semibold tabular-nums ${credit ? "text-emerald-700 dark:text-emerald-300" : "text-[var(--nx-text)]"}`}>
    {credit ? "+" : "−"}{credits.format(transaction.amountCredits)}
  </span>;
}

function Pagination({ pagination, onChange, label }: {
  pagination: PageResult<unknown>["pagination"]; onChange: (page: number) => void; label: string;
}) {
  if (pagination.total === 0 && pagination.page === 1) return null;
  const { page, totalPages, limit, total } = pagination;
  return (
    <nav aria-label={`${label} pagination`} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nx-border)] px-4 py-3">
      <p className="text-xs tabular-nums text-[var(--nx-muted)]">
        {page <= totalPages && total > 0 ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} of ${total}` : `Page ${page}`}
      </p>
      {totalPages > 1 || page > 1 ? (
        <div className="flex gap-2">
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)} className="nx-workspace-button min-h-9 min-w-9"><ChevronLeft size={16} aria-hidden="true" /></button>
          <button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => onChange(page + 1)} className="nx-workspace-button min-h-9 min-w-9"><ChevronRight size={16} aria-hidden="true" /></button>
        </div>
      ) : null}
    </nav>
  );
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="space-y-2 p-4 text-sm"><p role="alert" className="text-red-700 dark:text-red-300">{message}</p><button type="button" className="nx-workspace-button min-h-9" onClick={retry}>Retry</button></div>;
}
