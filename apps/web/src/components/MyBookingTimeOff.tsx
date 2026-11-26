"use client";

// My booking time off (ADR-091): booking staff add and remove their own time
// off, so customers can't book them then. Renders nothing for people who
// don't take bookings. The API keeps it to the caller's own time.

import { useCallback, useEffect, useState } from "react";
import { CalendarOff, Plus, Trash2 } from "lucide-react";
import { api, ApiClientError } from "../lib/api";

interface OwnBlock { id: string; startsAt: string; endsAt: string; reason: string | null }
interface OwnTimeOff { bookable: boolean; timezone: string; blocks: OwnBlock[] }

const field = "nx-workspace-field mt-1 block min-h-10 w-full rounded-lg";
const message = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

export function MyBookingTimeOff({ className = "" }: { className?: string }) {
  const [data, setData] = useState<OwnTimeOff | null>(null);
  const [wholeDays, setWholeDays] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fromTime, setFromTime] = useState("13:00");
  const [toTime, setToTime] = useState("14:00");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.get<OwnTimeOff>("/api/v1/appointments/my-time-off"));
    } catch {
      setData(null);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (!data?.bookable) return null;
  const timezone = data.timezone;
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, {
    timeZone: timezone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  });

  async function add() {
    setErr(null);
    if (!from) return setErr("Choose a start date.");
    const end = to || from;
    if (end < from || (!wholeDays && (!fromTime || !toTime || (end === from && toTime <= fromTime)))) {
      return setErr("Choose an end time after the start.");
    }
    setBusy(true);
    try {
      await api.post("/api/v1/appointments/my-time-off", {
        from, through: end, ...(wholeDays ? {} : { startTime: fromTime, endTime: toTime }), reason: reason.trim() || undefined,
      });
      setFrom(""); setTo(""); setReason("");
      await load();
    } catch (e) {
      setErr(message(e, "Unable to add this time off."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(block: OwnBlock) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/appointments/my-time-off/${encodeURIComponent(block.id)}`);
      await load();
    } catch (e) {
      setErr(message(e, "Unable to remove this time off."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="my-booking-time-off" className={`rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-sm sm:p-5 ${className}`}>
      <h2 id="my-booking-time-off" className="flex items-center gap-2 font-semibold">
        <CalendarOff aria-hidden="true" className="size-4 text-[var(--ag-green-strong)]" />My booking time off
      </h2>
      <p className="mt-1 text-xs text-[var(--nx-muted)]">Customers can&apos;t book you during these times. Times are in {timezone}.</p>
      {err && <p role="alert" className="mt-3 rounded-md border border-[var(--nx-border)] p-2 text-sm nx-action-danger">{err}</p>}

      {data.blocks.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--nx-muted)]">No time off planned.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--nx-border)] rounded-xl border border-[var(--nx-border)]">
          {data.blocks.map((block) => (
            <li key={block.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>
                {when(block.startsAt)} → {when(block.endsAt)}
                {block.reason && <span className="text-[var(--nx-muted)]"> · {block.reason}</span>}
              </span>
              <button type="button" disabled={busy} onClick={() => void remove(block)} aria-label={`Remove time off from ${when(block.startsAt)}`}
                className="nx-workspace-button nx-action-danger min-h-9 gap-1.5 rounded-lg px-2.5 text-xs">
                <Trash2 aria-hidden="true" className="size-3.5" />Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-emerald-600" checked={wholeDays} onChange={(e) => setWholeDays(e.target.checked)} /> Whole days
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-medium text-[var(--nx-muted)]">From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
          </label>
          <label className="text-xs font-medium text-[var(--nx-muted)]">To (including)
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={field} />
          </label>
          {!wholeDays && (
            <>
              <label className="text-xs font-medium text-[var(--nx-muted)]">Start time
                <input type="time" value={fromTime} onChange={(e) => setFromTime(e.target.value)} className={field} />
              </label>
              <label className="text-xs font-medium text-[var(--nx-muted)]">End time
                <input type="time" value={toTime} onChange={(e) => setToTime(e.target.value)} className={field} />
              </label>
            </>
          )}
        </div>
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Reason (optional)
          <input value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="Leave, training…" className={field} />
        </label>
        <div className="flex justify-end">
          <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10 gap-1.5 rounded-lg">
            <Plus aria-hidden="true" className="size-4" />{busy ? "Saving…" : "Add time off"}
          </button>
        </div>
      </form>
    </section>
  );
}
