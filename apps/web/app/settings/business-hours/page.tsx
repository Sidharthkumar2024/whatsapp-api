"use client";

// Settings → Business Hours. Workspace schedule for inbox availability and flows.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface DaySchedule {
  open: boolean;
  start: string;
  end: string;
}
interface Config {
  timezone: string;
  enabled: boolean;
  schedule: DaySchedule[];
  openNow: boolean;
}

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function defaultSchedule(): DaySchedule[] {
  return DAY_LABELS.map((_, day) => ({
    open: day >= 1 && day <= 5,
    start: "09:00",
    end: "17:00",
  }));
}

export default function BusinessHoursPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [timezone, setTimezone] = useState("UTC");
  const [enabled, setEnabled] = useState(false);
  const [schedule, setSchedule] = useState<DaySchedule[]>(defaultSchedule());
  const [openNow, setOpenNow] = useState<boolean | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setErr(null);
      const c = await api.get<Config>("/api/v1/business-hours");
      setTimezone(c.timezone);
      setEnabled(c.enabled);
      setSchedule(c.schedule.length === 7 ? c.schedule : defaultSchedule());
      setOpenNow(c.openNow);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load business hours.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function setDay(i: number, patch: Partial<DaySchedule>) {
    setSchedule((s) => s.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setOk(false);
    setBusy(true);
    try {
      const c = await api.put<Config>("/api/v1/business-hours", { timezone, enabled, schedule });
      setOpenNow(c.openNow);
      setTimezone(c.timezone);
      setOk(true);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save business hours.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Business Hours</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Set when your team is available. Flows using the outside business hours trigger follow this schedule.
          </p>
        </div>
        {openNow !== null && enabled && (
          <span
            className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium ${
              openNow ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"
            }`}
          >
            {openNow ? "Open now" : "Closed now"}
          </span>
        )}
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {ok && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          Business hours saved.
        </div>
      )}

      <form onSubmit={save} className="max-w-2xl space-y-5 rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex-1">
            <label className="block text-sm font-medium text-slate-700">Timezone (IANA)</label>
            <input
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="e.g. Asia/Kolkata, America/New_York"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-slate-300"
            />
            Enforce business hours
          </label>
        </div>

        <p className="text-xs text-slate-600">
          If the end time is earlier than the start time, the shift ends the next day.
        </p>
        <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {schedule.map((d, i) => (
            <div key={i} className="flex items-center gap-3 px-3 py-2">
              <span className="w-24 text-sm font-medium text-slate-700">{DAY_LABELS[i]}</span>
              <label className="flex w-20 items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={d.open}
                  onChange={(e) => setDay(i, { open: e.target.checked })}
                  className="rounded border-slate-300"
                />
                {d.open ? "Open" : "Closed"}
              </label>
              <input
                type="time"
                value={d.start}
                disabled={!d.open}
                onChange={(e) => setDay(i, { start: e.target.value })}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50 disabled:text-slate-400"
              />
              <span className="text-slate-400">–</span>
              <input
                type="time"
                value={d.end}
                disabled={!d.open}
                onChange={(e) => setDay(i, { end: e.target.value })}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50 disabled:text-slate-400"
              />
            </div>
          ))}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save business hours"}
        </button>
      </form>
    </DashboardShell>
  );
}
