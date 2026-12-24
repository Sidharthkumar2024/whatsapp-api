"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { PartnerWalletTopUp } from "../../../src/components/partner/PartnerWalletTopUp";
import { api, browserSessionIsCurrent, captureBrowserSession, tokenStore } from "../../../src/lib/api";
import { isImpersonating } from "../../../src/lib/jwtDecode";

type Wallet = {
  status: "ACTIVE" | "SUSPENDED";
  billingMode: "PREPAID" | "POSTPAID";
  balanceCredits: number;
  reservedCredits: number;
  creditLimit: number;
  lowBalanceThreshold: number;
};

type Transaction = {
  id: string;
  direction: "CREDIT" | "DEBIT";
  amountCredits: number;
  balanceAfterCredits: number;
  reason: string;
  createdAt: string;
};

type WalletResult = {
  workspace: string;
  wallet: Wallet | null;
  transactions: Transaction[] | null;
};

const credits = new Intl.NumberFormat("en-IN");
const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default function PartnerWalletPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const tenantId = user?.tenantId;
  const workspace = tenantId && user ? `${tenantId}:${user.id}` : null;
  const [loaded, setLoaded] = useState<WalletResult | null>(null);
  const [refresh, setRefresh] = useState(0);
  const result = loaded?.workspace === workspace ? loaded : null;
  const wallet = result?.wallet;

  useEffect(() => {
    if (!workspace || !tenantId) return;
    const controller = new AbortController();
    const session = captureBrowserSession();
    const path = `/api/v1/wallets/${encodeURIComponent(tenantId)}`;
    const options = { signal: controller.signal };
    void Promise.allSettled([
      api.get<{ wallet: Wallet }>(`${path}?walletType=PARTNER_CREDIT`, options),
      api.get<{ items: Transaction[] }>(`${path}/transactions?walletType=PARTNER_CREDIT&limit=25`, options),
    ]).then(([balance, ledger]) => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
        setLoaded({
          workspace,
          wallet: balance.status === "fulfilled" ? balance.value.wallet : null,
          transactions: ledger.status === "fulfilled" ? ledger.value.items : null,
        });
      }
    });
    return () => controller.abort();
  }, [refresh, tenantId, workspace]);

  const refreshWallet = useCallback(() => {
    setLoaded(null);
    setRefresh((value) => value + 1);
  }, []);

  if (loading || !user) return <PortalLoading label="Loading partner wallet…" />;
  const canTopUp = (user.partnerRole ?? "OWNER") === "OWNER" && !isImpersonating(tokenStore.getAccess());

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="nx-surface flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Partner wallet</h1>
            <p className="mt-1.5 text-sm leading-6 text-[var(--nx-muted)]">Credits for your partner plan and additional customer accounts.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/partner/plan" className="nx-workspace-button min-h-10 px-4">Partner plan</Link>
            <Link href="/partner/customers" className="nx-workspace-button min-h-10 px-4">Customers</Link>
          </div>
        </header>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <section className="nx-surface p-5 sm:p-6" aria-labelledby="partner-wallet-balance">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="partner-wallet-balance" className="font-semibold text-[var(--nx-text)]">Available balance</h2>
              <button type="button" className="nx-workspace-button min-h-10 px-3 text-sm" onClick={refreshWallet}>Refresh</button>
            </div>
            {!result && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading balance…</p>}
            {result && !wallet && <p role="alert" className="mt-3 text-sm text-[var(--nx-muted)]">The partner credit balance could not be loaded.</p>}
            {wallet && (
              <>
                <p className="mt-2 text-3xl font-bold tracking-tight text-[var(--nx-text)]">{credits.format(wallet.balanceCredits)} <span className="text-sm font-medium text-[var(--nx-muted)]">credits</span></p>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div><dt className="text-[var(--nx-muted)]">Status</dt><dd className="mt-1 font-semibold">{wallet.status === "ACTIVE" ? "Active" : "Suspended"}</dd></div>
                  <div><dt className="text-[var(--nx-muted)]">Billing mode</dt><dd className="mt-1 font-semibold">{wallet.billingMode === "PREPAID" ? "Prepaid" : "Postpaid"}</dd></div>
                  <div><dt className="text-[var(--nx-muted)]">Reserved</dt><dd className="mt-1 font-semibold">{credits.format(wallet.reservedCredits)}</dd></div>
                  <div><dt className="text-[var(--nx-muted)]">Credit limit</dt><dd className="mt-1 font-semibold">{credits.format(wallet.creditLimit)}</dd></div>
                </dl>
                {wallet.balanceCredits <= wallet.lowBalanceThreshold && (
                  <p role="status" className="mt-4 rounded-lg bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">
                    {wallet.balanceCredits <= 0 ? "Your wallet is empty." : "Your wallet balance is below its low-balance threshold."}
                  </p>
                )}
              </>
            )}
          </section>
          {canTopUp ? (
            <PartnerWalletTopUp key={workspace} onSettled={refreshWallet} />
          ) : (
            <section className="nx-surface p-5 sm:p-6" aria-labelledby="partner-wallet-topups">
              <h2 id="partner-wallet-topups" className="font-semibold text-[var(--nx-text)]">Top-up payments</h2>
              <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">The owner can add partner credits from their own session.</p>
            </section>
          )}
        </div>

        <section className="nx-surface p-5 sm:p-6" aria-labelledby="partner-wallet-ledger">
          <h2 id="partner-wallet-ledger" className="font-semibold text-[var(--nx-text)]">Recent ledger</h2>
          {!result && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading transactions…</p>}
          {result && !result.transactions && <p role="alert" className="mt-3 text-sm text-[var(--nx-muted)]">The ledger could not be loaded. Refresh the wallet to try again.</p>}
          {result?.transactions?.length === 0 && <p className="mt-3 text-sm text-[var(--nx-muted)]">No partner credit transactions yet.</p>}
          {Boolean(result?.transactions?.length) && (
            <ul className="mt-3 divide-y divide-[var(--nx-border)]">
              {result?.transactions?.map((transaction) => (
                <li key={transaction.id} className="flex flex-wrap justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium text-[var(--nx-text)]">{transaction.reason}</p>
                    <p className="mt-1 text-xs text-[var(--nx-muted)]">{date.format(new Date(transaction.createdAt))}</p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p className={transaction.direction === "CREDIT" ? "font-semibold text-[var(--ag-green-strong)]" : "font-semibold text-[var(--nx-text)]"}>
                      {transaction.direction === "CREDIT" ? "+" : "−"}{credits.format(transaction.amountCredits)} credits
                    </p>
                    <p className="mt-1 text-xs text-[var(--nx-muted)]">Balance {credits.format(transaction.balanceAfterCredits)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PartnerShell>
  );
}
