"use client";

// Month view for Appointments: a Monday-first grid of the whole month with
// up to three bookings per day, a "+N more" count and time off. Picking a day
// opens it in the Day view.

import { appointmentDateAt, type BlockedTime, type WeekAppointment } from "./AppointmentTools";
import { inMonth, monthGrid } from "../lib/monthGrid";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHOWN_PER_DAY = 3;

const CHIP: Record<string, string> = {
  PENDING: "bg-amber-500/10 text-amber-800 dark:text-amber-200",
  CONFIRMED: "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]",
  COMPLETED: "bg-sky-500/10 text-sky-800 dark:text-sky-200",
  NO_SHOW: "bg-red-500/10 text-red-800 dark:text-red-200",
  CANCELLED: "bg-[var(--nx-surface-raised)] text-[var(--nx-subtle)] line-through",
};

export function AppointmentMonth({ month, today, timezone, appointments, blocks, onPickDay }: {
  /** First day of the month shown ("YYYY-MM-01"). */
  month: string;
  /** Today in the workspace time zone. */
  today: string;
  timezone: string;
  appointments: WeekAppointment[];
  blocks: BlockedTime[];
  onPickDay: (date: string) => void;
}) {
  const { days } = monthGrid(month);
  const byDay = new Map<string, WeekAppointment[]>();
  for (const a of appointments) {
    const day = appointmentDateAt(new Date(a.scheduledAt), timezone);
    byDay.set(day, [...(byDay.get(day) ?? []), a]);
  }
  const blockedOn = (day: string) => blocks.some((b) =>
    appointmentDateAt(new Date(b.startsAt), timezone) <= day && appointmentDateAt(new Date(Date.parse(b.endsAt) - 1), timezone) >= day);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeZone: timezone, hour: "2-digit", minute: "2-digit" });

  return (
    <div className="overflow-x-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)]">
      <div role="grid" aria-label="Month calendar" className="grid min-w-[44rem] grid-cols-7">
        <div role="row" className="contents">
          {WEEKDAYS.map((d) => (
            <div key={d} role="columnheader" className="border-b border-[var(--nx-border)] px-2 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--nx-subtle)]">{d}</div>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, week) => (
          <div key={week} role="row" className="contents">
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const items = (byDay.get(day) ?? []).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
              const active = items.filter((a) => a.status !== "CANCELLED").length;
              const outside = !inMonth(day, month);
              const label = new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
              return (
                <div key={day} role="gridcell" className={`min-h-28 border-b border-e border-[var(--nx-border)] p-1.5 ${outside ? "bg-[var(--nx-surface-raised)]" : ""}`}>
                  <button
                    type="button"
                    onClick={() => onPickDay(day)}
                    aria-label={`${label}: ${active} booking${active === 1 ? "" : "s"}. Open day`}
                    className="flex w-full items-center justify-between rounded-md px-1 py-0.5 text-start hover:bg-[var(--nx-console-nav-hover,var(--nx-surface-raised))] focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]"
                  >
                    <span className={`grid size-6 place-items-center rounded-full text-xs font-bold tabular-nums ${day === today ? "bg-[var(--nx-console-primary-bg,#0a0a0b)] text-[var(--nx-console-primary-text,#fff)]" : outside ? "text-[var(--nx-subtle)]" : "text-[var(--nx-text)]"}`}>
                      {Number(day.slice(8))}
                    </span>
                    {blockedOn(day) && <span className="rounded bg-[var(--nx-surface-raised)] px-1 text-[10px] font-semibold text-[var(--nx-muted)]">Time off</span>}
                  </button>
                  <ul className="mt-1 space-y-0.5">
                    {items.slice(0, SHOWN_PER_DAY).map((a) => (
                      <li key={a.id} title={`${time(a.scheduledAt)} · ${a.contact.name} · ${a.service.name}${a.assignedAgent ? ` · ${a.assignedAgent.name}` : ""}`}
                        className={`truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${CHIP[a.status] ?? CHIP.CONFIRMED}`}>
                        <span className="tabular-nums">{time(a.scheduledAt)}</span> {a.contact.name}
                      </li>
                    ))}
                  </ul>
                  {items.length > SHOWN_PER_DAY && (
                    <button type="button" onClick={() => onPickDay(day)} className="mt-0.5 px-1.5 text-[11px] font-semibold text-[var(--nx-muted)] hover:text-[var(--nx-text)]">
                      +{items.length - SHOWN_PER_DAY} more
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
