"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CalendarOff,
  CheckCircle2,
  Clock3,
  Gauge,
  Plus,
  Save,
  Settings2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api, ApiClientError } from "../lib/api";

type Availability = "AVAILABLE" | "BUSY" | "OFFLINE";
type MemberRole = "AGENT" | "TEAM_LEAD";

interface Shift {
  id: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  enabled: boolean;
}

interface TimeOff {
  id: string;
  startsAt: string;
  endsAt: string;
  reason: string;
}

interface WorkforceConfig {
  availability: Availability;
  acceptsNewAssignments: boolean;
  maxOpenConversations: number;
  timezone: string;
  livePresenceEnabled: boolean;
  weeklyShifts: Shift[];
  timeOff: TimeOff[];
}

interface WorkforceMember {
  id: string;
  name: string;
  email: string;
  role: MemberRole;
  status: string;
  assignedTeam: { id: string; name: string } | null;
  config: WorkforceConfig;
  configured: boolean;
  liveOnline: boolean;
  openConversationCount: number;
  eligibility: {
    eligible: boolean;
    reasons: string[];
    onShift: boolean;
    onTimeOff: boolean;
    remainingCapacity: number;
  };
}

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const CONTROL =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100 disabled:text-slate-400";

const REASON_LABEL: Record<string, string> = {
  USER_INACTIVE: "Account inactive",
  NOT_ACCEPTING: "Routing paused",
  UNAVAILABLE: "Not available",
  HEARTBEAT_STALE: "Offline",
  OUTSIDE_SHIFT: "Off shift",
  TIME_OFF: "On leave",
  AT_CAPACITY: "At capacity",
};

function errorMessage(error: unknown): string {
  return error instanceof ApiClientError
    ? error.message
    : "Unable to update workforce settings.";
}

function minuteToTime(value: number): string {
  const hour = Math.floor(value / 60)
    .toString()
    .padStart(2, "0");
  const minute = (value % 60).toString().padStart(2, "0");
  return `${hour}:${minute}`;
}

function timeToMinute(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function timezoneOffsetMs(timezone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return (
    Date.UTC(
      value("year"),
      value("month") - 1,
      value("day"),
      value("hour"),
      value("minute"),
      value("second"),
    ) - instant.getTime()
  );
}

/** Convert a timezone-local form value to the matching UTC instant. */
function localInputToIso(value: string, timezone: string): string {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Invalid date and time.");
  const [, year, month, day, hour, minute] = match.map(Number);
  const wallClockUtc = Date.UTC(year, month - 1, day, hour, minute);
  let instant = new Date(wallClockUtc);
  // Run twice so dates near daylight-saving transitions use the offset at the
  // target instant rather than the offset at the first UTC approximation.
  for (let pass = 0; pass < 2; pass += 1) {
    instant = new Date(wallClockUtc - timezoneOffsetMs(timezone, instant));
  }
  return instant.toISOString();
}

function formatInTimezone(value: string, timezone: string): string {
  try {
    return new Date(value).toLocaleString(undefined, { timeZone: timezone });
  } catch {
    return new Date(value).toLocaleString();
  }
}

export function WorkforceConsole({
  currentUserRole,
}: {
  currentUserRole: "BUSINESS_ADMIN" | "TEAM_LEAD";
}) {
  const [members, setMembers] = useState<WorkforceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<WorkforceMember | null>(null);
  const [draft, setDraft] = useState<WorkforceConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [leaveDraft, setLeaveDraft] = useState({
    startsAt: "",
    endsAt: "",
    reason: "",
  });

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await api.get<{ members: WorkforceMember[] }>(
        "/api/v1/workforce",
      );
      setMembers(data.members);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(
    () => ({
      eligible: members.filter((member) => member.eligibility.eligible).length,
      online: members.filter((member) => member.liveOnline).length,
      onShift: members.filter((member) => member.eligibility.onShift).length,
      atCapacity: members.filter((member) =>
        member.eligibility.reasons.includes("AT_CAPACITY"),
      ).length,
    }),
    [members],
  );

  function canManage(member: WorkforceMember): boolean {
    return currentUserRole === "BUSINESS_ADMIN" || member.role === "AGENT";
  }

  async function patchMember(
    member: WorkforceMember,
    patch: Partial<WorkforceConfig>,
  ) {
    setBusyId(member.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.patch<WorkforceMember>(
        `/api/v1/workforce/members/${member.id}`,
        patch,
      );
      setMembers((current) =>
        current.map((row) => (row.id === updated.id ? updated : row)),
      );
      setNotice(`${member.name}'s routing profile was updated.`);
      return updated;
    } catch (error) {
      setError(errorMessage(error));
      return null;
    } finally {
      setBusyId(null);
    }
  }

  function openEditor(member: WorkforceMember) {
    setEditing(member);
    setDraft(structuredClone(member.config));
    setLeaveDraft({ startsAt: "", endsAt: "", reason: "" });
  }

  function commitCapacity(
    member: WorkforceMember,
    input: HTMLInputElement,
  ): void {
    const next = Number(input.value);
    if (!Number.isInteger(next) || next < 1 || next > 100) {
      input.value = String(member.config.maxOpenConversations);
      setError("Open capacity must be a whole number from 1 to 100.");
      return;
    }
    if (next !== member.config.maxOpenConversations) {
      void patchMember(member, { maxOpenConversations: next });
    }
  }

  async function saveEditor() {
    if (!editing || !draft) return;
    const updated = await patchMember(editing, draft);
    if (updated) {
      setEditing(null);
      setDraft(null);
    }
  }

  function addShift() {
    if (!draft) return;
    setDraft({
      ...draft,
      weeklyShifts: [
        ...draft.weeklyShifts,
        {
          id: crypto.randomUUID(),
          dayOfWeek: 1,
          startMinute: 540,
          endMinute: 1020,
          enabled: true,
        },
      ],
    });
  }

  function updateShift(id: string, patch: Partial<Shift>) {
    if (!draft) return;
    setDraft({
      ...draft,
      weeklyShifts: draft.weeklyShifts.map((shift) =>
        shift.id === id ? { ...shift, ...patch } : shift,
      ),
    });
  }

  function removeShift(id: string) {
    if (!draft) return;
    setDraft({
      ...draft,
      weeklyShifts: draft.weeklyShifts.filter((shift) => shift.id !== id),
    });
  }

  function addTimeOff() {
    if (!draft || !leaveDraft.startsAt || !leaveDraft.endsAt) return;
    let startsAt: string;
    let endsAt: string;
    try {
      startsAt = localInputToIso(leaveDraft.startsAt, draft.timezone);
      endsAt = localInputToIso(leaveDraft.endsAt, draft.timezone);
    } catch {
      setError("Enter a valid IANA timezone and time-off window.");
      return;
    }
    if (Date.parse(endsAt) <= Date.parse(startsAt)) {
      setError("Time off must end after it starts.");
      return;
    }
    setDraft({
      ...draft,
      timeOff: [
        ...draft.timeOff,
        {
          id: crypto.randomUUID(),
          startsAt,
          endsAt,
          reason: leaveDraft.reason.trim(),
        },
      ],
    });
    setLeaveDraft({ startsAt: "", endsAt: "", reason: "" });
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading workforce…
      </div>
    );
  }

  return (
    <section className="space-y-5">
      <div>
        <h2 className="font-semibold text-slate-950">Workforce and routing</h2>
        <p className="mt-1 text-sm text-slate-500">
          Route only to staff who are available, on shift, not on leave, and
          below their capacity.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          {notice}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MiniMetric
          icon={CheckCircle2}
          label="Routable now"
          value={summary.eligible}
        />
        <MiniMetric
          icon={Activity}
          label="Live online"
          value={summary.online}
        />
        <MiniMetric icon={Clock3} label="On shift" value={summary.onShift} />
        <MiniMetric
          icon={Gauge}
          label="At capacity"
          value={summary.atCapacity}
        />
      </div>

      {members.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Invite an agent before configuring workforce routing.
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {members.map((member) => {
            const manageable = canManage(member);
            const statusLabel = member.eligibility.eligible
              ? "Routable"
              : member.eligibility.reasons
                  .map((reason) => REASON_LABEL[reason] ?? reason)
                  .join(" · ");
            return (
              <article
                key={member.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-950 font-bold text-white">
                      {member.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold text-slate-950">
                        {member.name}
                      </h3>
                      <p className="truncate text-xs text-slate-500">
                        {member.role === "TEAM_LEAD" ? "Team lead" : "Agent"}
                        {member.assignedTeam
                          ? ` · ${member.assignedTeam.name}`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex w-fit rounded-full border px-2.5 py-1 text-xs font-semibold ${member.eligibility.eligible ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}
                  >
                    {statusLabel}
                  </span>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Availability
                    <select
                      value={member.config.availability}
                      disabled={!manageable || busyId === member.id}
                      onChange={(event) =>
                        void patchMember(member, {
                          availability: event.target.value as Availability,
                        })
                      }
                      className={`${CONTROL} mt-1.5`}
                    >
                      <option value="AVAILABLE">Available</option>
                      <option value="BUSY">Busy</option>
                      <option value="OFFLINE">Offline</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Open capacity
                    <input
                      key={`${member.id}-${member.config.maxOpenConversations}`}
                      type="number"
                      min={1}
                      max={100}
                      defaultValue={member.config.maxOpenConversations}
                      disabled={!manageable || busyId === member.id}
                      onBlur={(event) =>
                        commitCapacity(member, event.currentTarget)
                      }
                      className={`${CONTROL} mt-1.5`}
                    />
                  </label>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Current load
                    </p>
                    <p className="mt-1 text-xl font-semibold text-slate-950">
                      {member.openConversationCount}/
                      {member.config.maxOpenConversations}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <label className="flex items-center gap-2 text-sm text-slate-600">
                    <input
                      type="checkbox"
                      checked={member.config.acceptsNewAssignments}
                      disabled={!manageable || busyId === member.id}
                      onChange={(event) =>
                        void patchMember(member, {
                          acceptsNewAssignments: event.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    Accept new assignments
                  </label>
                  <button
                    type="button"
                    onClick={() => openEditor(member)}
                    disabled={!manageable}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Settings2 className="h-4 w-4" aria-hidden="true" />
                    Shifts and time off
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing && draft && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="workforce-editor-title"
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
          >
            <header className="sticky top-0 z-10 flex items-start justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
              <div>
                <h3
                  id="workforce-editor-title"
                  className="font-semibold text-slate-950"
                >
                  {editing.name}&apos;s schedule
                </h3>
                <p className="text-xs text-slate-500">
                  All times use {draft.timezone}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close schedule editor"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>

            <div className="space-y-6 p-5 sm:p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  IANA timezone
                  <input
                    value={draft.timezone}
                    onChange={(event) =>
                      setDraft({ ...draft, timezone: event.target.value })
                    }
                    className={`${CONTROL} mt-1.5`}
                    list="workforce-timezones"
                  />
                  <datalist id="workforce-timezones">
                    <option value="Asia/Kolkata" />
                    <option value="UTC" />
                    <option value="Asia/Dubai" />
                    <option value="Europe/London" />
                    <option value="America/New_York" />
                  </datalist>
                </label>
                <label className="flex items-center gap-2 self-end rounded-xl border border-slate-200 p-3 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.livePresenceEnabled}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        livePresenceEnabled: event.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  Require live heartbeat for routing
                </label>
              </div>

              <section>
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h4 className="font-semibold text-slate-900">
                      Weekly shifts
                    </h4>
                    <p className="text-xs text-slate-500">
                      No shifts means unrestricted hours.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addShift}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
                    shift
                  </button>
                </div>
                <div className="space-y-2">
                  {draft.weeklyShifts.map((shift) => (
                    <div
                      key={shift.id}
                      className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1fr_130px_130px_auto] sm:items-center"
                    >
                      <select
                        value={shift.dayOfWeek}
                        onChange={(event) =>
                          updateShift(shift.id, {
                            dayOfWeek: Number(event.target.value),
                          })
                        }
                        className={CONTROL}
                      >
                        {DAYS.map((day, index) => (
                          <option key={day} value={index}>
                            {day}
                          </option>
                        ))}
                      </select>
                      <input
                        type="time"
                        value={minuteToTime(shift.startMinute)}
                        onChange={(event) =>
                          updateShift(shift.id, {
                            startMinute: timeToMinute(event.target.value),
                          })
                        }
                        className={CONTROL}
                        aria-label={`Start time for ${DAYS[shift.dayOfWeek]}`}
                      />
                      <input
                        type="time"
                        value={minuteToTime(shift.endMinute)}
                        onChange={(event) =>
                          updateShift(shift.id, {
                            endMinute: timeToMinute(event.target.value),
                          })
                        }
                        className={CONTROL}
                        aria-label={`End time for ${DAYS[shift.dayOfWeek]}`}
                      />
                      <button
                        type="button"
                        onClick={() => removeShift(shift.id)}
                        aria-label="Remove shift"
                        className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {draft.weeklyShifts.length === 0 && (
                    <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
                      No shift restrictions.
                    </p>
                  )}
                </div>
              </section>

              <section>
                <div className="mb-3">
                  <h4 className="font-semibold text-slate-900">
                    Time off and holidays
                  </h4>
                  <p className="text-xs text-slate-500">
                    Members are automatically excluded during these windows.
                  </p>
                </div>
                <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                  <input
                    type="datetime-local"
                    value={leaveDraft.startsAt}
                    onChange={(event) =>
                      setLeaveDraft({
                        ...leaveDraft,
                        startsAt: event.target.value,
                      })
                    }
                    className={CONTROL}
                    aria-label="Time off starts"
                  />
                  <input
                    type="datetime-local"
                    value={leaveDraft.endsAt}
                    onChange={(event) =>
                      setLeaveDraft({
                        ...leaveDraft,
                        endsAt: event.target.value,
                      })
                    }
                    className={CONTROL}
                    aria-label="Time off ends"
                  />
                  <input
                    value={leaveDraft.reason}
                    onChange={(event) =>
                      setLeaveDraft({
                        ...leaveDraft,
                        reason: event.target.value,
                      })
                    }
                    placeholder="Reason (optional)"
                    className={CONTROL}
                  />
                  <button
                    type="button"
                    onClick={addTimeOff}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                  >
                    <CalendarOff className="h-4 w-4" aria-hidden="true" /> Add
                    time off
                  </button>
                </div>
                <div className="mt-3 space-y-2">
                  {draft.timeOff.map((leave) => (
                    <div
                      key={leave.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm"
                    >
                      <div>
                        <p className="font-medium text-slate-800">
                          {leave.reason || "Time off"}
                        </p>
                        <p className="text-xs text-slate-500">
                            {formatInTimezone(leave.startsAt, draft.timezone)} →{" "}
                            {formatInTimezone(leave.endsAt, draft.timezone)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            timeOff: draft.timeOff.filter(
                              (row) => row.id !== leave.id,
                            ),
                          })
                        }
                        aria-label="Remove time off"
                        className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <footer className="sticky bottom-0 flex justify-end gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:px-6">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveEditor()}
                disabled={busyId === editing.id}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Save className="h-4 w-4" aria-hidden="true" /> Save schedule
              </button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}

function MiniMetric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Users;
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
        <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
      </div>
      <div className="mt-2 text-2xl font-semibold text-slate-950">{value}</div>
    </div>
  );
}
