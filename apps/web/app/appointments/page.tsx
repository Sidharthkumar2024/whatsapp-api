"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import {
  AppointmentCalendar, appointmentDateAt, AvailabilityDialog, BlockTimeDialog, moveAppointmentDate, NewAppointmentDialog,
  type Availability, type BlockedTime,
} from "../../src/components/AppointmentTools";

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
  PENDING: "bg-amber-50 text-amber-800",
  CONFIRMED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-600",
  COMPLETED: "bg-blue-50 text-blue-700",
  NO_SHOW: "bg-red-50 text-red-700",
};

const STATUS_LABELS: Record<Status, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  NO_SHOW: "No show",
};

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
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Appointment[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<"upcoming" | "day" | "week" | "all">(
    "upcoming",
  );
  const [dialog, setDialog] = useState<"availability" | "block" | "new" | null>(null);
  const [services, setServices] = useState<Array<{ id: string; name: string; durationMinutes: number; isActive: boolean }>>([]);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [blocks, setBlocks] = useState<BlockedTime[]>([]);
  const [calendarDate, setCalendarDate] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const timezone = availability?.timezone ?? "UTC";
  const calendar = filter === "day" || filter === "week";
  const date = calendarDate || appointmentDateAt(new Date(), timezone);
  const days = filter === "week" ? 7 : 1;
  const grouped = useMemo(() => groupByDate(items, timezone), [items, timezone]);
  const activeRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      setErr(null);
      const range = calendar ? `calendarStart=${date}&calendarDays=${days}` : "";
      const query = `limit=${calendar ? 200 : 100}${range ? `&${range}` : filter === "upcoming" ? `&from=${new Date().toISOString()}` : ""}`;
      const [data, unavailable] = await Promise.all([
        api.get<Appointment[]>(`/api/v1/appointments?${query}`, { signal: controller.signal }),
        range ? api.get<BlockedTime[]>(`/api/v1/appointments/blocks?${range}`, { signal: controller.signal }) : [],
      ]);
      if (controller.signal.aborted) return;
      setItems(data);
      setBlocks(unavailable);
    } catch (e) {
      if (!controller.signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Load failed");
    }
  }, [calendar, date, days, filter]);

  useEffect(() => {
    if (!user) return;
    void api.get<typeof services>("/api/v1/services").then(setServices).catch(() => setServices([]));
    void api.get<Availability>("/api/v1/appointments/availability").then(setAvailability).catch(() => setAvailability(null));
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
      const assignee =
        members.find((member) => member.id === assignedAgentId) ?? null;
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
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold">Appointments</h1>
          <p className="text-sm text-slate-500">
            All bookings from your public page and admin creations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "availability"} onClick={() => setDialog("availability")} className="nx-workspace-button">Availability</button>
        <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "block"} onClick={() => setDialog("block")} className="nx-workspace-button">Block time</button>
        <button type="button" aria-haspopup="dialog" aria-expanded={dialog === "new"} onClick={() => setDialog("new")} className="nx-workspace-button nx-workspace-button-primary">New appointment</button>
        <div role="group" aria-label="Appointment date range" className="nx-workspace-tabs">
          {(["upcoming", "day", "week", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className="nx-workspace-tab"
            >
              {f === "upcoming" ? "Upcoming" : f === "day" ? "Day" : f === "week" ? "Week" : "All"}
            </button>
          ))}
        </div>
        </div>
      </header>

      {availability && !availability.configured && (
        <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Availability is not set, so any time can be booked and double bookings are possible.{" "}
          <button type="button" className="font-semibold underline" onClick={() => setDialog("availability")}>Set availability</button>
        </p>
      )}
      <AvailabilityDialog open={dialog === "availability"} onClose={() => setDialog(null)} services={services}
        onSaved={(a) => setAvailability(a)} />
      <BlockTimeDialog open={dialog === "block"} onClose={() => setDialog(null)} timezone={availability?.timezone ?? "your time zone"}
        onSaved={() => void refresh()} />
      <NewAppointmentDialog open={dialog === "new"} onClose={() => setDialog(null)} services={services}
        defaultServiceId={availability?.defaultServiceId ?? null} onSaved={() => void refresh()} />

      {calendar && <div className="mb-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" className="nx-workspace-button" onClick={() => setCalendarDate(moveAppointmentDate(date, -days))}>Previous</button>
          <button type="button" className="nx-workspace-button" onClick={() => setCalendarDate(appointmentDateAt(new Date(), timezone))}>Today</button>
          <button type="button" className="nx-workspace-button" onClick={() => setCalendarDate(moveAppointmentDate(date, days))}>Next</button>
          <label className="flex items-center gap-2 text-sm text-[var(--nx-muted)]">Calendar date
            <input type="date" className="nx-workspace-field" value={date} onChange={(event) => setCalendarDate(event.target.value)} />
          </label>
          <span className="text-xs text-[var(--nx-muted)]">{timezone}</span>
        </div>
        <AppointmentCalendar start={date} count={days} timezone={timezone} appointments={items} blocks={blocks} />
      </div>}

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {!calendar && grouped.length === 0 && !err && (
        <div className="rounded-lg border border-dashed border-slate-200 p-10 text-center text-sm text-slate-500">
          No appointments in this view. Share your public booking link from the{" "}
          <a className="text-emerald-700 hover:underline" href="/services">
            Services
          </a>{" "}
          page.
        </div>
      )}

      <div className="space-y-6">
        {!calendar && grouped.map(([day, apps]) => (
          <section key={day}>
            <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
              {day}
            </h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-[1040px] w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Time</th>
                    <th className="px-4 py-2">Customer</th>
                    <th className="px-4 py-2">Service</th>
                    <th className="px-4 py-2">Assigned to</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Reminder</th>
                    <th className="px-4 py-2">Post-visit</th>
                    <th className="px-4 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {apps.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium">
                          {new Date(a.scheduledAt).toLocaleTimeString(
                            undefined,
                            {
                              hour: "numeric",
                              minute: "2-digit",
                              timeZone: timezone,
                            },
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {a.durationMinutes} min
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{a.contact.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {a.contact.phoneNumber}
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
                          className="w-40 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 disabled:opacity-50"
                        >
                          <option value="">Unassigned</option>
                          {members.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.name} ·{" "}
                              {member.role === "TEAM_LEAD" ? "Lead" : "Agent"}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLES[a.status]}`}
                        >
                          {STATUS_LABELS[a.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {a.reminderSentAt
                          ? `sent ${new Date(a.reminderSentAt).toLocaleTimeString()}`
                          : a.status === "CONFIRMED"
                            ? "auto-sent 24h before"
                            : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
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
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1">
                          {a.status === "PENDING" && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => setStatus(a.id, "CONFIRMED")}
                              className="rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Confirm
                            </button>
                          )}
                          {(a.status === "PENDING" ||
                            a.status === "CONFIRMED") && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => setStatus(a.id, "CANCELLED")}
                              className="rounded-md border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50 disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          )}
                          {a.status === "CONFIRMED" && (
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => setStatus(a.id, "COMPLETED")}
                              className="rounded-md border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50 disabled:opacity-50"
                            >
                              Done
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
