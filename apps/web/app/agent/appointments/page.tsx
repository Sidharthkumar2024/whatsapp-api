"use client";

import { phoneLabel } from "../../../src/lib/contactIdentity";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CalendarCheck2,
  CheckCircle2,
  Clock3,
  MessageCircle,
  Star,
} from "lucide-react";
import { AgentShell } from "../../../src/components/AgentShell";
import { MyBookingTimeOff } from "../../../src/components/MyBookingTimeOff";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

type Availability = "AVAILABLE" | "BUSY" | "OFFLINE";
type AppointmentStatus =
  "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";

interface WorkforceSelf {
  id: string;
  name: string;
  liveOnline: boolean;
  openConversationCount: number;
  config: {
    availability: Availability;
    acceptsNewAssignments: boolean;
    maxOpenConversations: number;
    timezone: string;
    livePresenceEnabled: boolean;
    weeklyShifts: Array<{
      id: string;
      dayOfWeek: number;
      startMinute: number;
      endMinute: number;
      enabled: boolean;
    }>;
    timeOff: Array<{
      id: string;
      startsAt: string;
      endsAt: string;
      reason: string;
    }>;
  };
  eligibility: {
    eligible: boolean;
    reasons: string[];
    onShift: boolean;
    onTimeOff: boolean;
    remainingCapacity: number;
  };
}

interface SelfPerformance {
  windowDays: number;
  openConversations: number;
  handledInWindow: number;
  resolvedInWindow: number;
  avgFirstResponseSeconds: number | null;
  slaBreaches: number;
  csatAverage: number | null;
  csatResponses: number;
  appointmentsToday: number;
  upcomingAppointments: number;
}

interface Appointment {
  id: string;
  scheduledAt: string;
  durationMinutes: number;
  status: AppointmentStatus;
  notes: string | null;
  contact: { id: string; name: string; phoneNumber: string };
  service: { id: string; name: string; priceInPaisa: number };
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STATUS_TONE: Record<AppointmentStatus, string> = {
  PENDING: "bg-amber-50 text-amber-700",
  CONFIRMED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-500",
  COMPLETED: "bg-blue-50 text-blue-700",
  NO_SHOW: "bg-rose-50 text-rose-700",
};

function minuteLabel(value: number): string {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function responseLabel(seconds: number | null): string {
  if (seconds === null) return "No data";
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback;
}

export default function AgentAppointmentsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["AGENT"],
  });
  const [workforce, setWorkforce] = useState<WorkforceSelf | null>(null);
  const [performance, setPerformance] = useState<SelfPerformance | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 30);
    try {
      setError(null);
      const [workforceData, performanceData, appointmentData] =
        await Promise.all([
          api.post<WorkforceSelf>("/api/v1/workforce/me/heartbeat", {}),
          api.get<SelfPerformance>("/api/v1/agent-performance/me?sinceDays=30"),
          api.get<Appointment[]>(
            `/api/v1/appointments?limit=200&from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`,
          ),
        ]);
      setWorkforce(workforceData);
      setPerformance(performanceData);
      setAppointments(appointmentData);
    } catch (error) {
      setError(errorMessage(error, "Unable to load your schedule."));
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [load, user]);

  const grouped = useMemo(() => {
    const result = new Map<string, Appointment[]>();
    for (const appointment of appointments) {
      const day = new Date(appointment.scheduledAt).toDateString();
      result.set(day, [...(result.get(day) ?? []), appointment]);
    }
    return [...result.entries()];
  }, [appointments]);

  async function setAvailability(availability: Availability) {
    setBusy("availability");
    try {
      setWorkforce(
        await api.patch<WorkforceSelf>("/api/v1/workforce/me/availability", {
          availability,
        }),
      );
    } catch (error) {
      setError(errorMessage(error, "Unable to change availability."));
    } finally {
      setBusy(null);
    }
  }

  async function setAppointmentStatus(id: string, status: AppointmentStatus) {
    setBusy(id);
    try {
      const updated = await api.patch<Appointment>(
        `/api/v1/appointments/${id}/status`,
        { status },
      );
      setAppointments((current) =>
        current.map((row) => (row.id === id ? updated : row)),
      );
      const refreshed = await api.get<SelfPerformance>(
        "/api/v1/agent-performance/me?sinceDays=30",
      );
      setPerformance(refreshed);
    } catch (error) {
      setError(errorMessage(error, "Unable to update the appointment."));
    } finally {
      setBusy(null);
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <AgentShell user={user} signOut={signOut}>
      <header className="mb-5 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
            My workday
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-950">
            Schedule and performance
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Your assigned appointments, live availability, shifts, and private
            performance metrics.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {(["AVAILABLE", "BUSY", "OFFLINE"] as const).map((availability) => (
            <button
              key={availability}
              type="button"
              disabled={busy === "availability"}
              onClick={() => void setAvailability(availability)}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${workforce?.config.availability === availability ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {availability === "AVAILABLE"
                ? "Available"
                : availability === "BUSY"
                  ? "Busy"
                  : "Offline"}
            </button>
          ))}
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={CheckCircle2}
          label="Resolved · 30d"
          value={performance?.resolvedInWindow ?? 0}
        />
        <Metric
          icon={Clock3}
          label="Avg response"
          value={responseLabel(performance?.avgFirstResponseSeconds ?? null)}
          compact
        />
        <Metric
          icon={Star}
          label="My CSAT"
          value={
            performance?.csatAverage === null ||
            performance?.csatAverage === undefined
              ? "No data"
              : `${performance.csatAverage}/5`
          }
          compact
        />
        <Metric
          icon={CalendarCheck2}
          label="Upcoming bookings"
          value={performance?.upcomingAppointments ?? 0}
        />
      </section>

      <section className="mb-5 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-950">Routing status</h2>
              <p className="text-xs text-slate-500">
                Live presence refreshes automatically while this page is open.
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${workforce?.eligibility.eligible ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
            >
              {workforce?.eligibility.eligible ? "Routable" : "Not routable"}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <StatusDatum
              label="Live"
              value={workforce?.liveOnline ? "Online" : "Offline"}
            />
            <StatusDatum
              label="Shift"
              value={workforce?.eligibility.onShift ? "On shift" : "Off shift"}
            />
            <StatusDatum
              label="Leave"
              value={workforce?.eligibility.onTimeOff ? "On leave" : "Clear"}
            />
            <StatusDatum
              label="Capacity"
              value={`${workforce?.openConversationCount ?? 0}/${workforce?.config.maxOpenConversations ?? 0}`}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-950">My weekly shifts</h2>
          <p className="text-xs text-slate-500">
            Timezone: {workforce?.config.timezone ?? "UTC"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {workforce?.config.weeklyShifts
              .filter((shift) => shift.enabled)
              .map((shift) => (
                <span
                  key={shift.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600"
                >
                  {DAYS[shift.dayOfWeek]} · {minuteLabel(shift.startMinute)}–
                  {minuteLabel(shift.endMinute)}
                </span>
              ))}
            {workforce?.config.weeklyShifts.filter((shift) => shift.enabled)
              .length === 0 && (
              <span className="text-sm text-slate-500">
                No shift restrictions.
              </span>
            )}
          </div>
        </div>
      </section>

      {/* ADR-091: shown only to people who take bookings. */}
      <MyBookingTimeOff className="mb-5" />

      {workforce && workforce.config.timeOff.length > 0 && (
        <section className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <h2 className="text-sm font-semibold text-amber-900">
            Scheduled time off
          </h2>
          <div className="mt-2 space-y-1 text-xs text-amber-800">
            {workforce.config.timeOff.map((leave) => (
              <p key={leave.id}>
                {leave.reason || "Time off"}:{" "}
                {new Date(leave.startsAt).toLocaleString()} →{" "}
                {new Date(leave.endsAt).toLocaleString()}
              </p>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-slate-950">My appointments</h2>
            <p className="text-sm text-slate-500">
              Only appointments assigned to you are shown.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            Next 30 days
          </span>
        </div>

        {grouped.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <CalendarCheck2
              className="mx-auto h-9 w-9 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-slate-700">
              No assigned appointments
            </p>
            <p className="mt-1 text-xs text-slate-500">
              New assigned bookings will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {grouped.map(([day, rows]) => (
              <section key={day}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {day}
                </h3>
                <div className="grid gap-3 lg:grid-cols-2">
                  {rows.map((appointment) => (
                    <article
                      key={appointment.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-slate-950">
                            {appointment.contact.name}
                          </p>
                          <p className="text-sm text-slate-500">
                            {appointment.service.name}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_TONE[appointment.status]}`}
                        >
                          {appointment.status.replace("_", " ").toLowerCase()}
                        </span>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                          {new Date(appointment.scheduledAt).toLocaleTimeString(
                            undefined,
                            { hour: "numeric", minute: "2-digit" },
                          )}{" "}
                          · {appointment.durationMinutes} min
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {phoneLabel(appointment.contact.phoneNumber)}
                        </span>
                      </div>
                      {appointment.notes && (
                        <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-500">
                          {appointment.notes}
                        </p>
                      )}
                      {(appointment.status === "PENDING" ||
                        appointment.status === "CONFIRMED") && (
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          {appointment.status === "PENDING" && (
                            <ActionButton
                              onClick={() =>
                                void setAppointmentStatus(
                                  appointment.id,
                                  "CONFIRMED",
                                )
                              }
                              disabled={busy === appointment.id}
                            >
                              Confirm
                            </ActionButton>
                          )}
                          {appointment.status === "CONFIRMED" && (
                            <ActionButton
                              onClick={() =>
                                void setAppointmentStatus(
                                  appointment.id,
                                  "COMPLETED",
                                )
                              }
                              disabled={busy === appointment.id}
                            >
                              Complete
                            </ActionButton>
                          )}
                          {appointment.status === "CONFIRMED" && (
                            <ActionButton
                              onClick={() =>
                                void setAppointmentStatus(
                                  appointment.id,
                                  "NO_SHOW",
                                )
                              }
                              disabled={busy === appointment.id}
                              muted
                            >
                              No show
                            </ActionButton>
                          )}
                          <ActionButton
                            onClick={() =>
                              void setAppointmentStatus(
                                appointment.id,
                                "CANCELLED",
                              )
                            }
                            disabled={busy === appointment.id}
                            muted
                          >
                            Cancel
                          </ActionButton>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </section>
    </AgentShell>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  compact = false,
}: {
  icon: typeof Activity;
  label: string;
  value: string | number;
  compact?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
        <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
      </div>
      <div
        className={`mt-2 font-semibold text-slate-950 ${compact ? "text-xl" : "text-2xl"}`}
      >
        {value}
      </div>
    </div>
  );
}

function StatusDatum({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 font-medium text-slate-800">{value}</p>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  muted = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled: boolean;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${muted ? "border border-slate-300 text-slate-600 hover:bg-slate-50" : "bg-emerald-700 text-white hover:bg-emerald-800"}`}
    >
      {children}
    </button>
  );
}
