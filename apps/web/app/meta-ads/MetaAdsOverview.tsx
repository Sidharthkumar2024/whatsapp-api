"use client";

import { useState } from "react";
import { BarChart3, CircleDollarSign, Eye, MousePointer2, Target, TrendingUp } from "lucide-react";

type Metric = "spend" | "clicks" | "impressions";
interface PerformanceCampaign {
  id: string;
  name: string;
  status: string;
  effective_status: string;
  insights: { spend?: string; clicks?: string; impressions?: string } | null;
}

function amount(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function MetaAdsOverview({ campaigns, currency, ready, busy, period }: {
  campaigns: PerformanceCampaign[];
  currency: string | null;
  ready: boolean;
  busy: boolean;
  period: string;
}) {
  const [metric, setMetric] = useState<Metric>("spend");
  const sum = (key: Metric) => {
    if (!ready) return null;
    const values = campaigns.map(campaign => amount(campaign.insights?.[key]));
    return values.some(value => value === null) ? null : values.reduce<number>((total, value) => total + (value ?? 0), 0);
  };
  const spend = sum("spend"), clicks = sum("clicks"), impressions = sum("impressions");
  const numeric = (value: number | null) => value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const money = (value: number | null) => {
    if (value === null) return "—";
    if (currency && /^[A-Z]{3}$/.test(currency)) {
      try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value); } catch { /* Keep the reported amount when a currency is unrecognized. */ }
    }
    return `${numeric(value)} · currency unavailable`;
  };
  const totals = [
    { label: "Total ad spend", value: money(spend), detail: "Sum of loaded campaign spend", Icon: CircleDollarSign },
    { label: "Impressions", value: numeric(impressions), detail: "Reported campaign impressions", Icon: Eye },
    { label: "Clicks", value: numeric(clicks), detail: "Meta campaign clicks", Icon: MousePointer2 },
    { label: "Click-through rate", value: impressions && clicks !== null ? `${numeric(clicks / impressions * 100)}%` : "—", detail: "Clicks ÷ impressions", Icon: TrendingUp },
    { label: "Cost per click", value: clicks && spend !== null ? money(spend / clicks) : "—", detail: "Spend ÷ clicks", Icon: Target },
    { label: "Active campaigns", value: ready ? `${campaigns.filter(campaign => (campaign.effective_status ?? campaign.status) === "ACTIVE").length} / ${campaigns.length}` : "—", detail: "Loaded Meta campaign statuses", Icon: BarChart3 },
  ];
  const rows = ready ? campaigns.flatMap(campaign => {
    const value = amount(campaign.insights?.[metric]);
    return value === null ? [] : [{ ...campaign, value }];
  }).sort((a, b) => b.value - a.value).slice(0, 8) : [];
  const max = Math.max(0, ...rows.map(row => row.value));

  return <section aria-labelledby="meta-performance-heading" className="mb-6 min-w-0 space-y-5">
    <div><h2 id="meta-performance-heading" className="text-lg font-semibold text-[var(--nx-text)]">Ad analytics</h2><p className="mt-1 text-xs text-[var(--nx-muted)]">{period} · Loaded campaigns in this ad account. Missing insight values remain unavailable.</p></div>
    <dl aria-label="Meta campaign summary" aria-busy={busy} className="grid gap-px overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-border)] sm:grid-cols-2 xl:grid-cols-3">
      {totals.map(({ label, value, detail, Icon }) => <div key={label} className="min-w-0 bg-[var(--nx-surface)] p-5">
        <dt className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-wide text-[var(--nx-muted)]">{label}<Icon size={17} aria-hidden="true" /></dt>
        <dd aria-label={`${label} value`} className="mt-3 break-words text-2xl font-semibold tabular-nums text-[var(--nx-text)]">{value}</dd>
        <dd className="mt-2 text-xs text-[var(--nx-muted)]">{detail}</dd>
      </div>)}
    </dl>
    <div className="nx-surface overflow-hidden rounded-2xl border border-[var(--nx-border)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nx-border)] px-5 py-4"><div><h3 className="text-sm font-semibold text-[var(--nx-text)]">Campaign performance comparison</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">Up to eight campaigns by the selected metric. This is a campaign comparison, not a daily trend.</p></div><div role="group" aria-label="Campaign comparison metric" className="flex flex-wrap gap-1.5">{(["spend", "clicks", "impressions"] as const).map(key => <button key={key} type="button" aria-pressed={metric === key} className="nx-workspace-button min-h-11 aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]" onClick={() => setMetric(key)}>{key[0].toUpperCase() + key.slice(1)}</button>)}</div></div>
      {!ready ? <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">{busy ? "Loading campaign analytics…" : "Campaign analytics are unavailable. Refresh to try again."}</p> : rows.length ? <ol aria-label={`${metric} by campaign`} className="space-y-5 p-5">{rows.map(row => <li key={row.id}><div className="mb-2 flex min-w-0 justify-between gap-4 text-sm"><span className="min-w-0 break-words text-[var(--nx-text)]">{row.name}</span><span className="shrink-0 font-semibold tabular-nums text-[var(--nx-text)]">{metric === "spend" ? money(row.value) : numeric(row.value)}</span></div><div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--nx-surface-raised)]"><div className="h-full rounded-full bg-[var(--ag-green-strong)]" style={{ width: `${max ? row.value / max * 100 : 0}%` }} /></div></li>)}</ol> : <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">{campaigns.length ? "Meta has not returned this metric for the loaded campaigns." : "No campaigns in the selected period."}</p>}
    </div>
  </section>;
}
