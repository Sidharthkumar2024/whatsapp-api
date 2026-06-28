"use client";

// AI Usage Report — tokens + cost over a window, broken down by feature + model.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface Bucket {
  key: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  costCents: number;
}
interface Report {
  sinceDays: number;
  totalRequests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costCents: number;
  byFeature: Bucket[];
  byModel: Bucket[];
}

const RANGES = [7, 30, 90];
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const num = (n: number) => n.toLocaleString();

export default function AiUsagePage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api
      .get<Report>(`/api/v1/ai-usage/report?sinceDays=${days}`)
      .then(setReport)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load usage."));
  }, [user, days]);

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const cards = report
    ? [
        ["Requests", num(report.totalRequests)],
        ["Total tokens", num(report.totalTokens)],
        ["Input / output", `${num(report.inputTokens)} / ${num(report.outputTokens)}`],
        ["Cost", usd(report.costCents)],
      ]
    : [];

  function table(title: string, rows: Bucket[]) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="font-medium text-slate-900">{title}</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2 text-right">Requests</th>
              <th className="px-4 py-2 text-right">Tokens</th>
              <th className="px-4 py-2 text-right">Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((b) => (
              <tr key={b.key}>
                <td className="px-4 py-2 font-medium text-slate-800">{b.key}</td>
                <td className="px-4 py-2 text-right text-slate-600">{num(b.requests)}</td>
                <td className="px-4 py-2 text-right text-slate-600">{num(b.tokens)}</td>
                <td className="px-4 py-2 text-right text-slate-600">{usd(b.costCents)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-sm text-slate-400">
                  No usage in this window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">AI Usage Report</h1>
          <p className="text-sm text-slate-500">Token consumption and cost across AI features.</p>
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {RANGES.map((r) => (
            <option key={r} value={r}>
              Last {r} days
            </option>
          ))}
        </select>
      </header>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {report && table("By feature", report.byFeature)}
        {report && table("By model", report.byModel)}
      </div>
    </DashboardShell>
  );
}
