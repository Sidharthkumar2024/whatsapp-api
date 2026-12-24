"use client";

// AI Usage Report — tokens + cost over a window, broken down by feature + model,
// plus the monthly spending limit and per-chat AI reply limit (ADR-077).

import { useEffect, useState, type FormEvent } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { AiKnowledgeNav } from "../../src/components/AiKnowledgeNav";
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
  byBillingSource?: Bucket[];
  byFeature: Bucket[];
  byModel: Bucket[];
  byDay: Array<{ day: string; requests: number; costCents: number }>;
  labels: Record<string, string>;
}
interface Limits {
  monthlyCapCents: number | null;
  dailyCapCents: number | null;
  todayCents: number;
  chatReplyCap: number | null;
  monthToDateCents: number;
  monthStart: string;
}

const RANGES = [7, 30, 90];
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const num = (n: number) => n.toLocaleString();

export default function AiUsagePage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [activity, setActivity] = useState<Array<{ id: string; action: string; resource: string; createdAt: string; user: { name: string } }> | null>(null);
  const [activityError, setActivityError] = useState(false);
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [dayInput, setDayInput] = useState("");
  const [capInput, setCapInput] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const isAdmin = user?.role === "BUSINESS_ADMIN";

  useEffect(() => {
    if (!user) return;
    api
      .get<Report>(`/api/v1/ai-usage/report?sinceDays=${days}`)
      .then(setReport)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load usage."));
  }, [user, days]);

  useEffect(() => {
    if (!user || user.role !== "BUSINESS_ADMIN") return;
    api.get<Limits>("/api/v1/ai-usage/limits").then((l) => {
      setLimits(l);
      setCapInput(l.monthlyCapCents == null ? "" : (l.monthlyCapCents / 100).toFixed(2));
      setDayInput(l.dailyCapCents == null ? "" : (l.dailyCapCents / 100).toFixed(2));
      setChatInput(l.chatReplyCap == null ? "" : String(l.chatReplyCap));
    }).catch(() => setLimits(null));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    api.get<NonNullable<typeof activity>>("/api/v1/ai-usage/key-activity", { signal: controller.signal })
      .then(setActivity)
      .catch(() => { if (!controller.signal.aborted) setActivityError(true); });
    return () => controller.abort();
  }, [user, limits]);

  async function saveLimits(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setErr(null); setNotice(null);
    try {
      const cap = capInput.trim() === "" ? null : Math.round(Number(capInput) * 100);
      const day = dayInput.trim() === "" ? null : Math.round(Number(dayInput) * 100);
      if (day != null && (!Number.isFinite(day) || day < 0)) throw new Error("Enter the daily limit in dollars, or leave it empty for no limit.");
      const chat = chatInput.trim() === "" ? null : Math.floor(Number(chatInput));
      if (cap != null && (!Number.isFinite(cap) || cap < 0)) throw new Error("Enter the monthly limit in dollars, or leave it empty for no limit.");
      if (chat != null && (!Number.isFinite(chat) || chat < 1)) throw new Error("Enter at least 1 reply per chat, or leave it empty for no limit.");
      setLimits(await api.put<Limits>("/api/v1/ai-usage/limits", { monthlyCapCents: cap, dailyCapCents: day, chatReplyCap: chat }));
      setNotice("AI limits saved.");
    } catch (e2) {
      setErr(e2 instanceof ApiClientError || e2 instanceof Error ? e2.message : "Unable to save limits.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !user) return <PortalLoading />;

  const cards = report
    ? [
        ["Requests", num(report.totalRequests)],
        ["Total tokens", num(report.totalTokens)],
        ["Input / output", `${num(report.inputTokens)} / ${num(report.outputTokens)}`],
        ["Estimated cost", usd(report.costCents)],
      ]
    : [];

  function table(title: string, rows: Bucket[]) {
    return (
      <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]">
        <div className="border-b border-[var(--nx-border)] px-4 py-3">
          <h2 className="font-medium text-[var(--nx-text)]">{title}</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2 text-right">Requests</th>
              <th className="px-4 py-2 text-right">Tokens</th>
              <th className="px-4 py-2 text-right">Est. cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((b) => (
              <tr key={b.key}>
                <td className="px-4 py-2 font-medium text-[var(--nx-text)]">{report?.labels?.[b.key] ?? b.key}</td>
                <td className="px-4 py-2 text-right text-[var(--nx-muted)]">{num(b.requests)}</td>
                <td className="px-4 py-2 text-right text-[var(--nx-muted)]">{num(b.tokens)}</td>
                <td className="px-4 py-2 text-right text-[var(--nx-muted)]">{usd(b.costCents)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-sm text-[var(--nx-muted)]">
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
      <AiKnowledgeNav current="/ai-usage" role={user.role} permissions={access?.permissions} knowledge={features?.knowledgeBase} agents={features?.aiAgents} />
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Usage &amp; limits</h1>
          <p className="text-sm text-[var(--nx-muted)]">Token consumption and cost across AI features.</p>
        </div>
        <select
          aria-label="Usage period"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="nx-workspace-field nx-workspace-select min-h-11 rounded-xl"
        >
          {RANGES.map((r) => (
            <option key={r} value={r}>
              Last {r} days
            </option>
          ))}
        </select>
      </header>

      {err && <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {notice && <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

      {isAdmin && limits && (() => {
        const cap = limits.monthlyCapCents;
        const pct = cap ? Math.min(100, Math.round((limits.monthToDateCents / cap) * 100)) : 0;
        const reached = cap != null && limits.monthToDateCents >= cap;
        return (
          <section aria-labelledby="ai-limits" className="mb-6 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <h2 id="ai-limits" className="text-base font-semibold text-[var(--nx-text)]">Limits</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">
              This month so far: <strong className="text-[var(--nx-text)]">{usd(limits.monthToDateCents)}</strong>
              {cap != null ? <> of {usd(cap)} ({pct}%)</> : " · no monthly limit"}
              <br />
              Today: <strong className="text-[var(--nx-text)]">{usd(limits.todayCents)}</strong>
              {limits.dailyCapCents != null ? ` of ${usd(limits.dailyCapCents)}` : " · no daily limit"}
            </p>
            {limits.dailyCapCents != null && limits.todayCents >= limits.dailyCapCents && <p className="nx-action-danger mt-2 text-sm font-semibold">Today&apos;s limit is reached: AI features are paused until tomorrow or until you raise the limit.</p>}
            {cap != null && (
              <div className="mt-2 h-2 w-full max-w-md overflow-hidden rounded-full bg-[var(--nx-surface-raised)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Monthly AI spending used">
                <div className={`h-full rounded-full ${reached ? "bg-red-600" : pct >= 80 ? "bg-amber-500" : "bg-emerald-600"}`} style={{ width: `${pct}%` }} />
              </div>
            )}
            {reached && <p className="nx-action-danger mt-2 text-sm font-semibold">Limit reached: AI features are paused and AI bot chats go to your team until next month or until you raise the limit.</p>}
            <form onSubmit={saveLimits} className="mt-4 grid max-w-2xl gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Monthly AI spending limit (USD)
                <input inputMode="decimal" value={capInput} onChange={(e) => setCapInput(e.target.value)} placeholder="No limit" className="nx-workspace-field mt-1.5 block min-h-10 w-full rounded-xl" />
                <span className="mt-1 block font-normal text-[var(--nx-muted)]">When reached, every AI feature stops until next month. You get one alert.</span>
              </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Daily AI spending limit (USD)
                <input inputMode="decimal" value={dayInput} onChange={(e) => setDayInput(e.target.value)} placeholder="No limit" className="nx-workspace-field mt-1.5 block min-h-10 w-full rounded-xl" />
                <span className="mt-1 block font-normal text-[var(--nx-muted)]">When reached, every AI feature stops until the next day (UTC).</span>
              </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                AI replies per chat in 24 hours
                <input inputMode="numeric" value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="No limit" className="nx-workspace-field mt-1.5 block min-h-10 w-full rounded-xl" />
                <span className="mt-1 block font-normal text-[var(--nx-muted)]">After this many, the AI bot hands the chat to your team and you are alerted.</span>
              </label>
              <div><button type="submit" disabled={saving} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl">{saving ? "Saving…" : "Save limits"}</button></div>
            </form>
          </section>
        );
      })()}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <p className="text-xs uppercase tracking-wide text-[var(--nx-muted)]">{label}</p>
            <p className="mt-1 text-xl font-semibold text-[var(--nx-text)]">{value}</p>
          </div>
        ))}
      </div>

      {report && report.byDay.length > 0 && (() => {
        const max = Math.max(1, ...report.byDay.map((d) => d.costCents));
        const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
        return (
          <section aria-labelledby="ai-cost-by-day" className="mb-6 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <h2 id="ai-cost-by-day" className="font-medium text-[var(--nx-text)]">Estimated cost per day</h2>
            <p className="text-xs text-[var(--nx-muted)]">Highest day: {usd(Math.max(0, ...report.byDay.map((d) => d.costCents)))}</p>
            <div className="mt-3 flex h-32 items-end gap-[2px] border-b border-[var(--nx-border)]" role="img" aria-label="AI cost per day; use the table below for exact values">
              {report.byDay.map((d) => (
                <div key={d.day} className="group relative flex h-full flex-1 items-end" title={`${label(d.day)}: ${usd(d.costCents)} · ${num(d.requests)} requests`}>
                  <div className="w-full rounded-t-[4px] bg-emerald-600" style={{ height: d.costCents ? `${Math.max(2, (d.costCents / max) * 100)}%` : 0 }} />
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-xs text-white group-hover:block">
                    {label(d.day)}: {usd(d.costCents)} · {num(d.requests)} requests
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-[var(--nx-muted)]">
              <span>{label(report.byDay[0].day)}</span><span>{label(report.byDay[report.byDay.length - 1].day)}</span>
            </div>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-[var(--nx-muted)]">Show as table</summary>
              <table className="mt-2 w-full max-w-md text-sm">
                <thead className="text-left text-xs text-[var(--nx-muted)]"><tr><th className="py-1">Day</th><th className="py-1 text-right">Requests</th><th className="py-1 text-right">Est. cost</th></tr></thead>
                <tbody>
                  {report.byDay.filter((d) => d.requests > 0).map((d) => (
                    <tr key={d.day} className="border-t border-slate-100"><td className="py-1">{label(d.day)}</td><td className="py-1 text-right">{num(d.requests)}</td><td className="py-1 text-right">{usd(d.costCents)}</td></tr>
                  ))}
                  {report.byDay.every((d) => d.requests === 0) && <tr><td colSpan={3} className="py-2 text-[var(--nx-muted)]">No usage in this window.</td></tr>}
                </tbody>
              </table>
            </details>
          </section>
        );
      })()}

      <div className="grid gap-6 lg:grid-cols-2">
        {report && table("By feature and bot", report.byFeature)}
        {report && table("By model", report.byModel)}
        {report?.byBillingSource && table("By billing source", report.byBillingSource)}
      </div>
      <section aria-labelledby="ai-key-activity" className="mt-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
        <h2 id="ai-key-activity" className="font-semibold">Key activity</h2>
        {activityError ? <p role="alert">Could not load key activity.</p>
          : !activity ? <p role="status">Loading key activity…</p>
          : activity.length === 0 ? <p className="mt-2 text-sm text-[var(--nx-muted)]">No changes yet.</p>
          : <ul className="mt-2 divide-y divide-[var(--nx-border)]">
            {activity.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
              <span>{item.user.name} · {item.resource === "AiLimits" ? "AI limits" : "AI provider"} · {item.action.toLowerCase()}</span>
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
            </li>)}
          </ul>}
      </section>
    </DashboardShell>
  );
}
