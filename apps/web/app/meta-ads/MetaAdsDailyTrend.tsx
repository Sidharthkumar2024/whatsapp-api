"use client";

import { useEffect, useRef, useState } from "react";
import { ApiClientError } from "../../src/lib/api";
import { useScopedPlatformApi } from "../../src/hooks/useScopedPlatformApi";

type Metric = "spend" | "clicks" | "impressions";
type DatePreset = "today" | "yesterday" | "last_7d" | "last_28d" | "this_month";
interface Day { dateStart: string; dateStop: string; spend: number | null; clicks: number | null; impressions: number | null }
interface DailyResult { accountId: string; datePreset: DatePreset; rows: Day[]; truncated: boolean }
const metrics: Metric[] = ["spend", "clicks", "impressions"];
const names = { spend: "Spend", clicks: "Clicks", impressions: "Impressions" };

/** Parent keys this read-only workspace by actor, connection and date selection. */
export function MetaAdsDailyTrend({ accountId, datePreset, period, currency, timeZoneName }: {
  accountId: string; datePreset: DatePreset; period: string; currency: string | null; timeZoneName: string | null;
}) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [data, setData] = useState<DailyResult | null>(null), [metric, setMetric] = useState<Metric>("spend");
  const [loading, setLoading] = useState(false), [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function load() {
    if (request.current || !isCurrent()) return;
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null); setData(null);
    try {
      const result = await api.get<DailyResult>(`/api/v1/meta-ads/analytics/daily?datePreset=${datePreset}`, { signal: controller.signal });
      if (!controller.signal.aborted && isCurrent()) {
        if (result.accountId !== accountId || result.datePreset !== datePreset) throw new Error("The ad account or date selection changed. Reload the connection before trying again.");
        setData(result);
      }
    } catch (cause) {
      if (!controller.signal.aborted && isCurrent()) setError(cause instanceof ApiClientError ? cause.message : cause instanceof Error ? cause.message : "Daily insights could not load.");
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted && isCurrent()) setLoading(false);
    }
  }
  const numeric = (value: number | null) => value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  function money(value: number | null) {
    if (value === null) return "—";
    if (currency && /^[A-Z]{3}$/.test(currency)) {
      try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value); } catch { /* Show the amount without inventing a currency. */ }
    }
    return `${numeric(value)} · currency unavailable`;
  }
  const format = (value: number | null, selected: Metric) => selected === "spend" ? money(value) : numeric(value);
  const rows = data?.rows ?? [], known = rows.filter(row => row[metric] !== null), maximum = Math.max(1, ...known.map(row => row[metric]!));
  const firstDay = rows.length ? Date.parse(rows[0].dateStart + "T00:00:00Z") : 0, lastDay = rows.length ? Date.parse(rows[rows.length - 1].dateStart + "T00:00:00Z") : 0;
  const xPosition = (row: Day) => firstDay === lastDay ? 345 : 60 + (Date.parse(row.dateStart + "T00:00:00Z") - firstDay) * 560 / (lastDay - firstDay);
  const segments: string[][] = [];
  rows.forEach((row, index) => {
    if (index && Date.parse(row.dateStart + "T00:00:00Z") - Date.parse(rows[index - 1].dateStart + "T00:00:00Z") !== 86_400_000 && segments.at(-1)?.length) segments.push([]);
    if (row[metric] === null) { if (segments.at(-1)?.length) segments.push([]); return; }
    if (!segments.length) segments.push([]);
    segments.at(-1)!.push(`${xPosition(row)},${160 - row[metric]! * 140 / maximum}`);
  });
  if (invalidated) return <p role="status" className="nx-surface mb-4 p-5 text-sm">The browser account changed. Reopen Meta Ads to load current daily insights.</p>;
  return <section aria-labelledby="daily-trend-heading" className="nx-surface mb-5 min-w-0 space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 id="daily-trend-heading" className="text-lg font-semibold text-[var(--nx-text)]">Daily ad performance</h2><p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">{period} · Account {accountId}. Account-level Meta totals for returned days{timeZoneName ? ` in ${timeZoneName}` : "; account time zone unavailable"}. Missing metrics and omitted days are not filled with zero.</p></div><button type="button" className="nx-workspace-button min-h-10 px-4" disabled={loading} onClick={() => void load()}>{loading ? "Loading daily trend…" : data ? "Refresh daily trend" : error ? "Retry daily trend" : "Load daily trend"}</button></div>
    {error && <p role="alert" className="nx-status-danger rounded-xl border p-3 text-sm">{error} No daily result is shown for this failed read.</p>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading reported daily insights from Meta…</p>}
    {!data && !loading && !error && <p className="text-sm text-[var(--nx-muted)]">Choose Load daily trend to read this account and date range. This does not create or change an ad.</p>}
    {data && !rows.length && <p role="status" className="text-sm text-[var(--nx-muted)]">Meta returned no daily rows for this account and date range. This is an empty report, not a confirmed zero-spend result.</p>}
    {data?.truncated && <p role="status" className="nx-status-warning rounded-xl border p-3 text-sm">The bounded report is incomplete. It reached a paging or row limit, or Meta did not provide a usable next cursor.</p>}
    {!!rows.length && <>
      <div role="group" aria-label="Daily trend metric" className="flex flex-wrap gap-2">{metrics.map(value => <button key={value} type="button" aria-pressed={metric === value} onClick={() => setMetric(value)} className={`nx-workspace-button min-h-11 px-4 ${metric === value ? "nx-workspace-button-primary" : ""}`}>{names[value]}</button>)}</div>
      <figure className="min-w-0 rounded-xl border border-[var(--nx-border)] p-3"><figcaption className="mb-2 flex flex-wrap justify-between gap-2 text-sm font-medium text-[var(--nx-text)]"><span>Daily {names[metric].toLowerCase()}{metric === "spend" ? currency ? ` · ${currency}` : " · currency unavailable" : ""}</span><span className="text-xs font-normal text-[var(--nx-muted)]">Highest reported: {known.length ? format(Math.max(...known.map(row => row[metric]!)), metric) : "—"}</span></figcaption>
        <svg role="img" aria-labelledby="daily-chart-title" aria-describedby="daily-chart-description" viewBox="0 0 640 190" className="block w-full text-[var(--ag-green-strong)]">
          <title id="daily-chart-title">Daily {names[metric].toLowerCase()} trend</title><desc id="daily-chart-description">{rows.length} reported days; {known.length} with a known {names[metric].toLowerCase()} value. Gaps are unavailable values, not zero. Exact dates and values are in the daily table below.</desc>
          <path d="M60 20V160H620" fill="none" stroke="var(--nx-border-strong)" />
          {segments.filter(segment => segment.length > 1).map((points, index) => <polyline key={index} points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" />)}
          {rows.map(row => row[metric] === null ? null : <circle key={row.dateStart} cx={xPosition(row)} cy={160 - row[metric]! * 140 / maximum} r="3.5" fill="currentColor"><title>{row.dateStart}: {format(row[metric], metric)}</title></circle>)}
          <text className="hidden sm:block" x="53" y="164" textAnchor="end" fill="var(--nx-muted)" fontSize="11">0</text>
          <text className="hidden sm:block" x="53" y="25" textAnchor="end" fill="var(--nx-muted)" fontSize="11">{new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(known.length ? Math.max(...known.map(row => row[metric]!)) : 0)}</text>
          <text className="hidden sm:block" x="60" y="183" fill="var(--nx-muted)" fontSize="11">{rows[0].dateStart}</text><text className="hidden sm:block" x="620" y="183" textAnchor="end" fill="var(--nx-muted)" fontSize="11">{rows.at(-1)!.dateStart}</text>
        </svg>
        <div className="mt-1 flex justify-between gap-3 text-xs text-[var(--nx-muted)] sm:hidden"><span>{rows[0].dateStart}</span><span>{rows.at(-1)!.dateStart}</span></div>
        <p className="mt-2 text-xs leading-5 text-[var(--nx-muted)]">{known.length ? "Read every exact value in the table below. Points do not imply data for missing calendar days." : "Meta did not supply this metric for the returned days; no values are plotted."}</p>
      </figure>
      <div tabIndex={0} role="region" aria-label="Daily ad performance table" className="relative max-w-full overflow-x-auto rounded-xl border border-[var(--nx-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]"><table className="w-full min-w-[31rem] text-left text-sm"><caption className="sr-only">Meta account daily metrics. A dash means unavailable. Spend uses the saved account currency.</caption><thead className="bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"><tr>{["Date", "Spend", "Clicks", "Impressions"].map(label => <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-[var(--nx-border)]">{rows.map(row => <tr key={row.dateStart}><th scope="row" className="whitespace-nowrap px-4 py-3 font-medium text-[var(--nx-text)]">{row.dateStart}</th><td className="whitespace-nowrap px-4 py-3 text-[var(--nx-text)]">{money(row.spend)}</td><td className="px-4 py-3 text-[var(--nx-text)]">{numeric(row.clicks)}</td><td className="px-4 py-3 text-[var(--nx-text)]">{numeric(row.impressions)}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}
