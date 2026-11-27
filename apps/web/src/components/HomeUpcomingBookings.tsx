"use client";

// Home: the next five bookings (cancelled ones left out), in the business's
// booking time zone, with a link to Appointments. Agents only ever get their
// own bookings from the API; this card sits in the admin/lead Home section.

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { api } from "../lib/api";

interface UpcomingBooking {
  id: string;
  scheduledAt: string;
  status: string;
  contact: { name: string };
  service: { name: string };
  assignedAgent: { name: string } | null;
}

const SHOWN = 5;
const STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Pending", className: "bg-amber-500/10 text-amber-800 dark:text-amber-200" },
  CONFIRMED: { label: "Confirmed", className: "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" },
  COMPLETED: { label: "Completed", className: "bg-sky-500/10 text-sky-800 dark:text-sky-200" },
  NO_SHOW: { label: "No show", className: "bg-red-500/10 text-red-800 dark:text-red-200" },
};

function dayLabel(iso: string, timeZone: string) {
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone });
  const day = key(new Date(iso));
  const today = new Date();
  if (day === key(today)) return "Today";
  if (day === key(new Date(today.getTime() + 86_400_000))) return "Tomorrow";
  return new Date(iso).toLocaleDateString(undefined, { timeZone, weekday: "short", day: "numeric", month: "short" });
}

export function HomeUpcomingBookings() {
  const [items, setItems] = useState<UpcomingBooking[] | null>(null);
  const [timeZone, setTimeZone] = useState("UTC");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      api.get<UpcomingBooking[]>(`/api/v1/appointments?limit=${SHOWN * 2}&from=${encodeURIComponent(new Date().toISOString())}`, { signal }),
      api.get<{ timezone?: string }>("/api/v1/appointments/availability", { signal }).catch(() => null),
    ]).then(([bookings, availability]) => {
      setTimeZone(availability?.timezone || "UTC");
      setItems(bookings.filter((b) => b.status !== "CANCELLED").slice(0, SHOWN));
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  if (failed) return null;
  return (
    <section aria-labelledby="home-bookings-heading" className="nx-card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="home-bookings-heading" className="font-semibold text-[var(--nx-text)]">Upcoming bookings</h3>
          <p className="mt-1 text-xs text-[var(--nx-muted)]">Next {SHOWN} · times in {timeZone}</p>
        </div>
        <Link href="/appointments" className="nx-workspace-button">
          <CalendarDays aria-hidden="true" className="size-3.5" /> Appointments
        </Link>
      </div>
      {!items ? (
        <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">Loading bookings…</p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--nx-muted)]">No upcoming bookings. Share a booking link from Appointments to start taking them.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--nx-border)]">
          {items.map((b) => {
            const status = STATUS[b.status];
            return (
              <li key={b.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--nx-text)]">{b.contact.name}</p>
                  <p className="truncate text-xs text-[var(--nx-muted)]">{b.service.name}{b.assignedAgent ? ` · ${b.assignedAgent.name}` : ""}</p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="text-xs font-semibold tabular-nums text-[var(--nx-text)]">
                    {dayLabel(b.scheduledAt, timeZone)} · {new Date(b.scheduledAt).toLocaleTimeString(undefined, { timeZone, hour: "2-digit", minute: "2-digit" })}
                  </p>
                  {status && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${status.className}`}>{status.label}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
