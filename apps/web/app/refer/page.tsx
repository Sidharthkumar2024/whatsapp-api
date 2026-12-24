"use client";

// Refer & earn (ADR-080): the business's link and what it has earned.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface Overview {
  eligible: boolean;
  code: string | null;
  link: string | null;
  percent: number;
  months: number;
  totals: Record<string, { accrued: number; paid: number; void: number }>;
  referrals: Array<{ id: string; name: string; joinedAt: string | null; earningUntil: string | null; earning: boolean; earned: number }>;
}

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "—");

export default function ReferPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!user) return;
    api.get<Overview>("/api/v1/referrals").then(setData).catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load your referral link."));
  }, [user]);

  if (loading || !user) return <PortalLoading />;
  const currencies = data ? Object.keys(data.totals) : [];
  const primary = currencies[0] ?? "INR";
  const totals = data?.totals[primary] ?? { accrued: 0, paid: 0, void: 0 };

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Refer &amp; earn</h1>
        {data && <p className="max-w-2xl text-sm text-[var(--nx-muted)]">
          Share your link with other businesses. When a business signs up with it, you earn {data.percent}% of what it pays us for its first {data.months} months.
        </p>}
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!data ? (!err && <p className="text-sm text-[var(--nx-muted)]">Loading…</p>) : !data.eligible ? (
        <p className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm text-[var(--nx-muted)]">Refer &amp; earn isn&apos;t available for this account.</p>
      ) : (
        <>
          <section className="mb-5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">Your link</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="max-w-full break-all rounded bg-[var(--nx-surface-raised)] px-2 py-1.5 text-sm">{data.link}</code>
              <button type="button" disabled={!data.link} onClick={async () => {
                setCopyError(false);
                setCopied(false);
                try {
                  await navigator.clipboard.writeText(data.link ?? "");
                  setCopied(true);
                } catch {
                  setCopyError(true);
                }
              }} className="nx-workspace-button nx-workspace-button-primary min-h-10">
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            {copyError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Could not copy the link. Select it and copy it manually.</p>}
            <p className="mt-2 text-xs text-[var(--nx-muted)]">Code: <span className="font-mono">{data.code}</span>. Earnings are paid by our team as wallet credit or bank transfer.</p>
          </section>

          <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["Businesses referred", String(data.referrals.length)],
              ["Earned, not yet paid", money(totals.accrued, primary)],
              ["Paid to you", money(totals.paid, primary)],
              ["Still earning", String(data.referrals.filter((r) => r.earning).length)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
                <dt className="text-xs text-[var(--nx-muted)]">{label}</dt>
                <dd className="text-lg font-semibold text-[var(--nx-text)]">{value}</dd>
              </div>
            ))}
          </dl>
          {currencies.length > 1 && <p className="mb-3 text-xs text-[var(--nx-muted)]">Other currencies: {currencies.slice(1).map((c) => `${money(data.totals[c].accrued, c)} earned, ${money(data.totals[c].paid, c)} paid`).join("; ")}</p>}

          <section className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]">
            <h2 className="border-b border-[var(--nx-border)] px-4 py-3 text-sm font-semibold text-[var(--nx-text)]">Businesses you referred</h2>
            {data.referrals.length === 0 ? (
              <p className="p-4 text-sm text-[var(--nx-muted)]">No one has signed up with your link yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                    <tr><th className="px-4 py-2">Business</th><th className="px-4 py-2">Joined</th><th className="px-4 py-2">Earning until</th><th className="px-4 py-2 text-right">Earned</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--nx-border)]">
                    {data.referrals.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2">{r.name}</td>
                        <td className="px-4 py-2 text-[var(--nx-muted)]">{day(r.joinedAt)}</td>
                        <td className="px-4 py-2 text-[var(--nx-muted)]">{day(r.earningUntil)}{!r.earning && " (ended)"}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(r.earned, primary)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </DashboardShell>
  );
}
