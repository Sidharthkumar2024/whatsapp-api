"use client";

import { phoneLabel } from "../../src/lib/contactIdentity";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock3, Link2, Plus, Users, X } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import {
  AppointmentCalendar, appointmentDateAt, AvailabilityDialog, BlockTimeDialog, moveAppointmentDate, NewAppointmentDialog,
  type Availability, type BlockedTime,
} from "../../src/components/AppointmentTools";
import { BookingStaffDialog, type BookingStaff } from "../../src/components/BookingStaffDialog";
import { MyBookingTimeOff } from "../../src/components/MyBookingTimeOff";
import { AppointmentMonth } from "../../src/components/AppointmentMonth";
import { BookingLinksDialog } from "../../src/components/BookingLinksDialog";
import { monthGrid, monthStart, shiftMonth } from "../../src/lib/monthGrid";

type Status = "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";

interface Appointment {
  id: string;
  scheduledAt: string;
  durationMinutes: number;
  status: Status;
  notes: string | null;
  source: string;
  confirmationSentAt: string | null;
  reminderSentAt: string | null;
  postVisitSentAt: string | null;
  reviewRequestOptInAt: string | null;
  reviewRequestCampaignId: string | null;
  assignedAgentId: string | null;
  assignedAgent: { id: string; name: string } | null;
  contact: { id: string; name: string; phoneNumber: string };
  service: { id: string; name: string; priceInPaisa: number };
}

interface TeamMember {
  id: string;
  name: string;
  role: "TEAM_LEAD" | "AGENT";
  status: string;
}

interface TeamRoster {
  members: TeamMember[];
}

const STATUS_STYLES: Record<Status, string> = {
  PENDING: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  CONFIRMED: "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]",
  CANCELLED: "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
  COMPLETED: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200",
  NO_SHOW: "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200",
};
const button = "nx-workspace-button min-h-10 rounded-xl gap-2 px-3";
const rowButton = "nx-workspace-button min-h-9 rounded-lg gap-1.5 px-2.5 text-xs disabled:opacity-50";

const STATUS_LABELS: Record<Status, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  NO_SHOW: "No show",
};

const PAGE_SIZE = 200;
// A month can hold more bookings than one page; read up to 1,000 of them.
const MONTH_PAGES = 5;

async function loadMonth(query: string, signal: AbortSignal) {
  const items: Appointment[] = [];
  for (let page = 1; page <= MONTH_PAGES; page += 1) {
    const batch = await api.get<Appointment[]>(`/api/v1/appointments?${query}&page=${page}`, { signal });
    items.push(...batch);
    if (batch.length < PAGE_SIZE) return { items, truncated: false };
  }
  return { items, truncated: true };
}

function groupByDate(items: Appointment[], timezone: string): Array<[string, Appointment[]]> {
  const groups = new Map<string, Appointment[]>();
  for (const a of items) {
    const key = new Date(a.scheduledAt).toLocaleDateString(undefined, { timeZone: timezone, dateStyle: "full" });
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(a);
  }
  return [...groups.entries()];
}

export default function AppointmentsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Appointment[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"upcoming" | "day" | "week" | "month" | "all">(
    "upcoming",
  );
  const [dialog, setDialog] = useState<"availability" | "block" | "new" | "staff" | "links" | null>(null);
  // ADR-091: booking staff, and the calendar's person filter ("" = everyone).
  const [staff, setStaff] = useState<BookingStaff[]>([]);
  const [person, setPerson] = useState("");
  const bookable = useMemo(() => staff.filter((s) => s.active && s.memberActive), [staff]);
  const staffNames = useMemo(() => new Map(staff.map((s) => [s.userId, s.displayName])), [staff]);
  // Who a booking can be given to. Without booking staff: the team as before.
  // With booking staff: booking staff only, admins included — and only an
  // admin may give a booking to an admin (ADR-091).
  const assignOptions = useMemo(() => {
    const roleOf = (id: string) => members.find((m) => m.id === id)?.role;
    const label = (role: string | undefined) => (role === "TEAM_LEAD" ? "Lead" : role === "AGENT" ? "Agent" : "Admin");
    if (!bookable.length) return members.map((m) => ({ id: m.id, label: `${m.name} · ${label(m.role)}` }));
    return bookable
      .filter((s) => user?.role === "BUSINESS_ADMIN" || roleOf(s.userId))
      .map((s) => ({ id: s.userId, label: `${s.displayName} · ${label(roleOf(s.userId))}` }));
  }, [bookable, members, user?.role]);
  const [services, setServices] = useState<Array<{ id: string; name: string; durationMinutes: number; isActive: boolean }>>([]);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [blocks, setBlocks] = useState<BlockedTime[]>([]);
  const [calendarDate, setCalendarDate] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const timezone = availability?.timezone ?? "UTC";
  const calendar = filter === "day" || filter === "week" || filter === "month";
  const today = appointmentDateAt(new Date(), timezone);
  const date = calendarDate || today;
  const month = monthStart(date);
  const grid = useMemo(() => monthGrid(month), [month]);
  const rangeStart = filter === "month" ? grid.start : date;
  const days = filter === "month" ? grid.days.length : filter === "week" ? 7 : 1;
  const [truncated, setTruncated] = useState(false);
  const grouped = useMemo(() => groupByDate(items, timezone), [items, timezone]);
  const activeRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      setErr(null);
      const range = calendar ? `calendarStart=${rangeStart}&calendarDays=${days}` : "";
      const who = person ? `&assignedAgentId=${encodeURIComponent(person)}` : "";
      const query = `limit=${calendar ? PAGE_SIZE : 100}${range ? `&${range}` : filter === "upcoming" ? `&from=${new Date().toISOString()}` : ""}${who}`;
      const [loaded, unavailable] = await Promise.all([
        filter === "month"
          ? loadMonth(query, controller.signal)
          : api.get<Appointment[]>(`/api/v1/appointments?${query}`, { signal: controller.signal }).then((list) => ({ items: list, truncated: false })),
        range ? api.get<BlockedTime[]>(`/api/v1/appointments/blocks?${range}`, { signal: controller.signal }) : [],
      ]);
      if (controller.signal.aborted) return;
      setItems(loaded.items);
      setTruncated(loaded.truncated);
      setBlocks(person ? unavailable.filter((b) => !b.staffUserId || b.staffUserId === person) : unavailable);
    } catch (e) {
      if (!controller.signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Load failed");
    }
  }, [calendar, rangeStart, days, filter, person]);

  useEffect(() => {
    if (!user) return;
    void api.get<typeof services>("/api/v1/services").then(setServices).catch(() => setServices([]));
    void api.get<Availability>("/api/v1/appointments/availability").then(setAvailability).catch(() => setAvailability(null));
    void api.get<{ staff: BookingStaff[] }>("/api/v1/appointments/staff").then((r) => setStaff(r.staff)).catch(() => setStaff([]));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void refresh();
    return () => activeRequest.current?.abort();
  }, [refresh, user]);

  useEffect(() => {
    if (!user) return;
    void api
      .get<TeamRoster>("/api/v1/teams/members")
      .then((roster) =>
        setMembers(
          roster.members.filter(
            (member) =>
              member.status === "ACTIVE" &&
              (user.role === "BUSINESS_ADMIN" || member.role === "AGENT"),
          ),
        ),
      )
      .catch((error: unknown) => {
        setErr(
          error instanceof ApiClientError
            ? error.message
            : "Unable to load assignees",
        );
      });
  }, [user]);

  async function setStatus(id: string, status: Status) {
    setBusyId(id);
    try {
      await api.patch(`/api/v1/appointments/${id}`, { status });
      setItems((current) =>
        current.map((item) => (item.id === id ? { ...item, status } : item)),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  async function setAssignee(
    appointment: Appointment,
    assignedAgentId: string | null,
  ) {
    setBusyId(appointment.id);
    setErr(null);
    try {
      await api.patch(`/api/v1/appointments/${appointment.id}`, {
        assignedAgentId,
      });
      const assigneeName = assignedAgentId
        ? staffNames.get(assignedAgentId) ?? members.find((member) => member.id === assignedAgentId)?.name ?? null
        : null;
      const assignee = assignedAgentId && assigneeName ? { id: assignedAgentId, name: assigneeName } : null;
      setItems((current) =>
        current.map((item) =>
          item.id === appointment.id
            ? {
                ...item,
                assignedAgentId,
                assignedAgent: assignee
                  ? { id: assignee.id, name: assignee.name }
                  : null,
              }
            : item,
        ),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Assignment failed");
    } finally {
      setBusyId(null);
    }
  }

  if (loading || !user)
    return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Appointments</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            Manage bookings from your public booking page and your team.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Appointment actions">
          <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "availability"} onClick={() => setDialog("availability")} className={button}>
            <CalendarDays aria-hidden="true" className="size-4" />Availability
          </button>
          {user.role === "BUSINESS_ADMIN" && (
            <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "staff"} onClick={() => setDialog("staff")} className={button}>
              <Users aria-hidden="true" className="size-4" />Booking staff
            </button>
          )}
          {/* Blocking time needs TEAM_MANAGE; team leads add their own time off below. */}
          {user.role === "BUSINESS_ADMIN" && (
            <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "block"} onClick={() => setDialog("block")} className={button}>
              <Clock3 aria-hidden="true" className="size-4" />Block time
            </button>
          )}
          <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "links"} onClick={() => setDialog("links")} className={button}>
            <Link2 aria-hidden="true" className="size-4" />Booking links
          </button>
          <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "new"} onClick={() => setDialog("new")} className={`${button} nx-workspace-button-primary`}>
            <Plus aria-hidden="true" className="size-4" />New appointment
          </button>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2.5 sm:p-3">
        <div role="group" aria-label="Appointment date range" className="nx-workspace-tabs max-w-full flex-wrap gap-0.5">
          {(["upcoming", "day", "week", "month", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className="nx-workspace-tab min-h-9"
            >
              {f === "upcoming" ? "Upcoming" : f === "day" ? "Day" : f === "week" ? "Week" : f === "month" ? "Month" : "All"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {staff.length > 0 && (
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--nx-muted)]">Person
              <select value={person} onChange={(e) => setPerson(e.target.value)} className="nx-workspace-field nx-workspace-select min-h-9 rounded-lg px-2.5 text-xs">
                <option value="">Everyone</option>
                {staff.map((s) => <option key={s.userId} value={s.userId}>{s.displayName}</option>)}
              </select>
            </label>
          )}
          <span className="flex items-center gap-1.5 px-1 text-xs font-medium text-[var(--nx-muted)]"><Clock3 aria-hidden="true" className="size-3.5" />{timezone}</span>
        </div>
      </div>

      {/* With booking staff, their calendars already stop double bookings (ADR-091). */}
      {availability && !availability.configured && bookable.length === 0 && (
        <section aria-label="Availability needs setup" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-[var(--nx-warning-soft)] p-3.5 text-sm text-[var(--nx-text)]">
          <p className="flex items-start gap-2"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--nx-warning)]" />Availability is not set. Bookings can overlap until you set your available hours.</p>
          <button type="button" aria-haspopup="dialog" onClick={() => setDialog("availability")} className={button}><CalendarDays aria-hidden="true" className="size-4" />Set availability</button>
        </section>
      )}
      <AvailabilityDialog open={dialog === "availability"} onClose={() => setDialog(null)} services={services}
        onSaved={(a) => setAvailability(a)} />
      <BlockTimeDialog open={dialog === "block"} onClose={() => setDialog(null)} timezone={availability?.timezone ?? "your time zone"}
        people={bookable.map((s) => ({ userId: s.userId, name: s.displayName }))} onSaved={() => void refresh()} />
      <BookingStaffDialog open={dialog === "staff"} onClose={() => setDialog(null)} onChanged={setStaff} currentUserId={user.id}
        members={members.filter((m) => m.role === "AGENT" || m.role === "TEAM_LEAD")} services={services} businessWeekly={availability?.weekly ?? null} />
      {/* Team leads can't block the business; they manage their own booking time off. */}
      {user.role === "TEAM_LEAD" && <MyBookingTimeOff className="mb-4" />}
      {user.tenantId && <BookingLinksDialog open={dialog === "links"} onClose={() => setDialog(null)} tenantId={user.tenantId} services={services}
        staff={bookable.map((s) => ({ id: s.id, name: s.displayName }))} />}
      <NewAppointmentDialog open={dialog === "new"} onClose={() => setDialog(null)} services={services}
        defaultServiceId={availability?.defaultServiceId ?? null} onSaved={() => void refresh()} />

      {calendar && <section aria-label="Appointment calendar" className="mb-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label="Calendar navigation" className="flex flex-wrap gap-1.5">
            <button type="button" className={button} onClick={() => setCalendarDate(filter === "month" ? shiftMonth(date, -1) : moveAppointmentDate(date, -days))}><ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />Previous</button>
            <button type="button" className={button} onClick={() => setCalendarDate(today)}>Today</button>
            <button type="button" className={button} onClick={() => setCalendarDate(filter === "month" ? shiftMonth(date, 1) : moveAppointmentDate(date, days))}>Next<ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" /></button>
          </div>
          {filter === "month" && (
            <h2 className="text-base font-extrabold tracking-tight text-[var(--nx-text)]">
              {new Date(`${month}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "long", year: "numeric" })}
            </h2>
          )}
          <label className="flex flex-wrap items-center gap-2 text-sm text-[var(--nx-muted)]">Calendar date
            <input type="date" className="nx-workspace-field min-h-10 rounded-xl" value={date} onChange={(event) => setCalendarDate(event.target.value)} />
          </label>
        </div>
        {filter === "month" ? (
          <>
            <AppointmentMonth month={month} today={today} timezone={timezone} appointments={items} blocks={blocks}
              onPickDay={(day) => { setCalendarDate(day); setFilter("day"); }} />
            {truncated && <p className="mt-2 text-xs text-[var(--nx-muted)]">Showing the first 1,000 bookings this month. Open a day or week to see the rest.</p>}
          </>
        ) : (
          <AppointmentCalendar start={date} count={days} timezone={timezone} appointments={items} blocks={blocks} staffNames={staffNames} />
        )}
      </section>}

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-200">
          {err}
        </div>
      )}

      {!calendar && grouped.length === 0 && !err && (
        <div className="rounded-2xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-4 py-8 text-center">
          <span className="mx-auto grid size-10 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><CalendarPlus aria-hidden="true" className="size-5" /></span>
          <h2 className="mt-2 text-base font-semibold text-[var(--nx-text)]">No appointments in this view</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Share your booking link from Services.</p>
          <Link className={`${button} mt-3`} href="/services">Services<ArrowUpRight aria-hidden="true" className="size-4" /></Link>
        </div>
      )}

      <div className="space-y-6">
        {!calendar && grouped.map(([day, apps]) => (
          <section key={day} aria-label={day} className="overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-sm">
            <h2 className="flex items-center gap-2 px-3.5 py-3 text-sm font-semibold sm:px-4"><CalendarDays aria-hidden="true" className="size-4 shrink-0 text-[var(--ag-green-strong)]" />{day}</h2>
            <div role="region" aria-label="Appointment list" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="border-y border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-start text-xs text-[var(--nx-muted)]">
                  <tr>
                    {["Time", "Customer", "Service", "Assigned to", "Status", "Reminder", "Post-visit", "Actions"].map((heading) => (
                      <th scope="col" key={heading} className={`px-4 py-2.5 font-semibold ${heading === "Actions" ? "text-end" : "text-start"}`}>{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nx-border)]">
                  {apps.map((a) => (
                    <tr key={a.id} className="transition-colors hover:bg-[var(--nx-surface-raised)]">
                      <td className="px-4 py-3">
                        <div className="whitespace-nowrap font-semibold tabular-nums">
                          {new Date(a.scheduledAt).toLocaleTimeString(
                            undefined,
                            {
                              hour: "numeric",
                              minute: "2-digit",
                              timeZone: timezone,
                            },
                          )}
                        </div>
                        <div className="text-xs text-[var(--nx-muted)]">
                          {a.durationMinutes} min
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{a.contact.name}</div>
                        <div className="whitespace-nowrap text-xs tabular-nums text-[var(--nx-muted)]" dir="ltr">
                          {phoneLabel(a.contact.phoneNumber)}
                        </div>
                      </td>
                      <td className="px-4 py-3">{a.service.name}</td>
                      <td className="px-4 py-3">
                        <label className="sr-only" htmlFor={`assignee-${a.id}`}>
                          Assign {a.contact.name}&apos;s appointment
                        </label>
                        <select
                          id={`assignee-${a.id}`}
                          value={a.assignedAgentId ?? ""}
                          disabled={busyId === a.id}
                          onChange={(event) =>
                            void setAssignee(a, event.target.value || null)
                          }
                          className="nx-workspace-field nx-workspace-select min-h-9 w-40 rounded-lg px-2.5 text-xs disabled:opacity-50"
                        >
                          <option value="">Unassigned</option>
                          {/* ADR-091: with booking staff, upcoming bookings go to booking staff only. */}
                          {assignOptions.map((option) => (
                            <option key={option.id} value={option.id}>{option.label}</option>
                          ))}
                          {a.assignedAgent && !assignOptions.some((option) => option.id === a.assignedAgentId) && (
                            <option value={a.assignedAgent.id}>{a.assignedAgent.name}</option>
                          )}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-1 text-xs font-semibold ${STATUS_STYLES[a.status]}`}
                        >
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                          {STATUS_LABELS[a.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">
                        {a.reminderSentAt
                          ? `sent ${new Date(a.reminderSentAt).toLocaleTimeString()}`
                          : a.status === "CONFIRMED"
                            ? "auto-sent 24h before"
                            : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">
                        {a.reviewRequestCampaignId
                          ? "review request queued"
                          : !a.reviewRequestOptInAt
                            ? "not opted in"
                            : a.status === "COMPLETED"
                              ? "awaiting automation"
                              : a.status === "CONFIRMED"
                                ? "after visit"
                                : "—"}
                      </td>
                      <td className="px-4 py-3 text-end">
                        <div className="flex justify-end gap-1.5">
                          {a.status === "PENDING" && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => setStatus(a.id, "CONFIRMED")}
                              className={`${rowButton} nx-workspace-button-primary`}
                            >
                              <Check aria-hidden="true" className="size-3.5" />Confirm
                            </button>
                          )}
                          {(a.status === "PENDING" ||
                            a.status === "CONFIRMED") && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => setStatus(a.id, "CANCELLED")}
                              className={`${rowButton} nx-action-danger`}
                            >
                              <X aria-hidden="true" className="size-3.5" />Cancel
                            </button>
                          )}
                          {a.status === "CONFIRMED" && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => setStatus(a.id, "COMPLETED")}
                              className={`${rowButton} nx-action-positive`}
                            >
                              <Check aria-hidden="true" className="size-3.5" />Done
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </DashboardShell>
  );
}
