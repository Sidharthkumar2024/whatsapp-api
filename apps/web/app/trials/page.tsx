"use client";

// Super Admin → Trials: every partner-sold trial in a period, where it came
// from, days left, and whether it turned into a paid account.

import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

type State = "in_trial" | "ending_soon" | "activated" | "lapsed";
interface Row {
  customerId: string; customerName: string; partnerId: string; partnerName: string;
  source: "domain_signup" | "added_by_partner"; planName: string | null;
  startedAt: string; trialEndsAt: string | null; daysLeft: number | null; state: State;
  ownerEmail: string | null; ownerVerified: boolean; activatedAt: string | null;
}
interface Summary { inTrial: number; endingSoon: number; activated: number; lapsed: number; conversionPercent: number | null }
interface Data { since: string; rows: Row[]; summary: Summary }

const STATES: Array<{ key: State | "all"; label: string }> = [
  { key: "all", label: "All" }, { key: "in_trial", label: "In trial" }, { key: "ending_soon", label: "Ending soon" },
  { key: "activated", label: "Activated" }, { key: "lapsed", label: "Lapsed" },
];
const BADGE: Record<State, string> = {
  in_trial: "bg-sky-100 text-sky-800", ending_soon: "bg-amber-100 text-amber-800",
  activated: "bg-emerald-100 text-emerald-800", lapsed: "bg-slate-200 text-slate-700",
};
const LABEL: Record<State, string> = { in_trial: "In trial", ending_soon: "Ending soon", activated: "Activated", lapsed: "Lapsed" };
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—");

export default function TrialsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [state, setState] = useState<State | "all">("all");
  const [partner, setPartner] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      setData(await api.get<Data>(`/api/v1/admin/trials?days=${days}`));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load trials.");
    }
  }, [days]);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const partners = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of data?.rows ?? []) seen.set(r.partnerId, r.partnerName);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);
  const rows = (data?.rows ?? []).filter((r) => (state === "all" || r.state === state) && (!partner || r.partnerId === partner));

  if (loading || !user) return null;
  const s = data?.summary;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Trials</h1>
          <p className="max-w-3xl text-sm text-slate-500">Trials of customers sold by partners: where they came from, days left, and whether they became paid accounts.</p>
        </div>
        <label className="text-sm text-slate-600">Started in the last
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="ml-2 rounded-md border border-slate-300 px-2 py-1 text-sm">
            {[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d === 365 ? "year" : `${d} days`}</option>)}
          </select>
        </label>
      </header>

      {s && (
        <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
          {[
            ["In trial", s.inTrial], ["Ending in 2 days", s.endingSoon], ["Activated", s.activated], ["Lapsed", s.lapsed],
            ["Converted", s.conversionPercent === null ? "—" : `${s.conversionPercent}%`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-white p-3">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="text-xl font-semibold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex flex-wrap gap-2">
          {STATES.map((t) => (
            <button key={t.key} role="tab" aria-selected={state === t.key} type="button" onClick={() => setState(t.key)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${state === t.key ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <select aria-label="Partner" value={partner} onChange={(e) => setPartner(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
          <option value="">All partners</option>
          {partners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>

      {err && <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!data ? <p className="text-sm text-slate-500">Loading…</p> : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No trials match.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">Customer</th><th className="px-3 py-2">Partner</th><th className="px-3 py-2">Came from</th>
                <th className="px-3 py-2">Plan</th><th className="px-3 py-2">Started</th><th className="px-3 py-2">Trial</th><th className="px-3 py-2">State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.customerId} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">
                    <a href={`/tenants/${r.customerId}`} className="font-semibold text-slate-900 underline-offset-2 hover:underline">{r.customerName}</a>
                    {r.ownerEmail && <p className="text-xs text-slate-500">{r.ownerEmail}{!r.ownerVerified && <span className="ml-1 font-semibold text-amber-800">· email not verified</span>}</p>}
                  </td>
                  <td className="px-3 py-2"><a href={`/tenants/${r.partnerId}`} className="underline-offset-2 hover:underline">{r.partnerName}</a></td>
                  <td className="px-3 py-2">{r.source === "domain_signup" ? "Signed up on partner's site" : "Added by partner"}</td>
                  <td className="px-3 py-2">{r.planName ?? "—"}</td>
                  <td className="px-3 py-2">{day(r.startedAt)}</td>
                  <td className="px-3 py-2">
                    {r.state === "activated" ? `Paid since ${day(r.activatedAt)}`
                      : r.daysLeft !== null ? `${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"} left · ends ${day(r.trialEndsAt)}`
                      : `Ended ${day(r.trialEndsAt)}`}
                  </td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[r.state]}`}>{LABEL[r.state]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}
