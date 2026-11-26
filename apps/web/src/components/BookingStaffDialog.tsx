"use client";

// Appointments → Booking staff (ADR-091): the people customers book with,
// each with their own hours, services and how many customers at once.
// The API enforces every rule; this form only offers what it will accept.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Pencil, Plus, Trash2, X } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { staffSummary, weekProblem } from "../lib/bookingStaff";
import { Dialog, type WeeklyDay } from "./AppointmentTools";

export interface BookingStaff {
  id: string;
  userId: string;
  displayName: string;
  active: boolean;
  /** false when the member was deactivated or changed role; never offered. */
  memberActive: boolean;
  /** false = follows the business hours. */
  ownHours: boolean;
  weekly: WeeklyDay[];
  serviceIds: string[];
  capacity: number;
  sortOrder: number;
}

export interface StaffMember { id: string; name: string; role: string }
interface ServiceOption { id: string; name: string; isActive: boolean }

interface Draft {
  userId: string;
  isNew: boolean;
  displayName: string;
  active: boolean;
  ownHours: boolean;
  weekly: WeeklyDay[];
  serviceIds: string[];
  capacity: number;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const field = "nx-workspace-field mt-1 block min-h-10 w-full rounded-lg";
const message = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

function WeekEditor({ weekly, onChange }: { weekly: WeeklyDay[]; onChange: (weekly: WeeklyDay[]) => void }) {
  const setDay = (i: number, change: Partial<WeeklyDay>) => onChange(weekly.map((d, idx) => (idx === i ? { ...d, ...change } : d)));
  return (
    <div className="divide-y divide-[var(--nx-border)]">
      {weekly.map((day, i) => (
        <div key={DAYS[i]} className="grid min-w-0 gap-2 py-2 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
          <label className="flex min-h-9 items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-emerald-600" checked={day.open} onChange={(e) => setDay(i, {
              open: e.target.checked, ranges: e.target.checked && day.ranges.length === 0 ? [{ start: "10:00", end: "18:00" }] : day.ranges,
            })} />
            {DAYS[i]}
          </label>
          {!day.open ? <span className="self-center text-xs text-[var(--nx-muted)]">Not working</span> : (
            <div className="min-w-0 space-y-1.5">
              {day.ranges.map((r, ri) => (
                <div key={ri} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5">
                  <input type="time" required aria-label={`${DAYS[i]} from${ri ? ` ${ri + 1}` : ""}`} value={r.start} className="nx-workspace-field block w-full px-1.5"
                    onChange={(e) => setDay(i, { ranges: day.ranges.map((x, xi) => (xi === ri ? { ...x, start: e.target.value } : x)) })} />
                  <input type="time" required aria-label={`${DAYS[i]} to${ri ? ` ${ri + 1}` : ""}`} value={r.end} className="nx-workspace-field block w-full px-1.5"
                    onChange={(e) => setDay(i, { ranges: day.ranges.map((x, xi) => (xi === ri ? { ...x, end: e.target.value } : x)) })} />
                  {day.ranges.length > 1 ? (
                    <button type="button" aria-label={`Remove ${DAYS[i]} hours ${ri + 1}`} className="nx-workspace-button size-9 !px-0"
                      onClick={() => setDay(i, { ranges: day.ranges.filter((_, xi) => xi !== ri) })}><X aria-hidden="true" className="size-4" /></button>
                  ) : <span className="size-9" aria-hidden="true" />}
                </div>
              ))}
              {day.ranges.length < 4 && (
                <button type="button" className="nx-workspace-button text-xs" onClick={() => setDay(i, { ranges: [...day.ranges, { start: "", end: "" }] })}>
                  <Plus aria-hidden="true" className="size-4" />Add hours
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const ROLE_LABELS: Record<string, string> = { BUSINESS_ADMIN: "Admin", TEAM_LEAD: "Lead", AGENT: "Agent" };

export function BookingStaffDialog({ open, onClose, onChanged, members, services, businessWeekly, currentUserId }: {
  open: boolean;
  onClose: () => void;
  /** Called with the new list after every save or removal. */
  onChanged: (staff: BookingStaff[]) => void;
  /** Fallback list of members; the API's `candidates` (which include admins) win. */
  members: StaffMember[];
  services: ServiceOption[];
  businessWeekly: WeeklyDay[] | null;
  /** Marks "(you)" in the list so owners can add themselves. */
  currentUserId?: string;
}) {
  const [data, setData] = useState<{ staff: BookingStaff[]; unassignedUpcoming: number; candidates?: StaffMember[] } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [adding, setAdding] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const serviceNames = useMemo(() => new Map(services.map((s) => [s.id, s.name])), [services]);
  const activeServices = useMemo(() => services.filter((s) => s.isActive), [services]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const result = await api.get<{ staff: BookingStaff[]; unassignedUpcoming: number; candidates?: StaffMember[] }>("/api/v1/appointments/staff", { signal });
    if (signal?.aborted) return;
    setData(result);
    onChanged(result.staff);
  }, [onChanged]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setErr(null);
    setDraft(null);
    setData(null);
    load(controller.signal).catch((e) => { if (!controller.signal.aborted) setErr(message(e, "Unable to load booking staff.")); });
    return () => controller.abort();
  }, [open, load]);

  // Agents, team leads and admins (ADR-091); the page's member list is only a fallback.
  const pool = data?.candidates ?? members;
  const available = pool.filter((m) => !data?.staff.some((s) => s.userId === m.id));

  function edit(person: BookingStaff) {
    setErr(null);
    setDraft({
      userId: person.userId, isNew: false, displayName: person.displayName, active: person.active, ownHours: person.ownHours,
      weekly: person.weekly, serviceIds: person.serviceIds, capacity: person.capacity,
    });
  }

  function add() {
    const member = pool.find((m) => m.id === adding);
    if (!member) return;
    setErr(null);
    setDraft({
      userId: member.id, isNew: true, displayName: member.name, active: true, ownHours: false,
      weekly: businessWeekly ?? DAYS.map((_, d) => ({ open: d >= 1 && d <= 5, ranges: d >= 1 && d <= 5 ? [{ start: "10:00", end: "18:00" }] : [] })),
      serviceIds: [], capacity: 1,
    });
    setAdding("");
  }

  async function save() {
    if (!draft || busy) return;
    if (!draft.displayName.trim()) return setErr("Enter the name customers see.");
    if (draft.ownHours) {
      const problem = weekProblem(draft.weekly);
      if (problem) return setErr(problem);
    }
    setBusy(true);
    setErr(null);
    try {
      await api.put(`/api/v1/appointments/staff/${encodeURIComponent(draft.userId)}`, {
        displayName: draft.displayName.trim(),
        active: draft.active,
        capacity: draft.capacity,
        serviceIds: draft.serviceIds,
        weekly: draft.ownHours ? draft.weekly.map((d) => ({ open: d.open && d.ranges.length > 0, ranges: d.open ? d.ranges : [] })) : null,
      });
      setDraft(null);
      await load();
    } catch (e) {
      setErr(message(e, "Unable to save this person."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(person: BookingStaff) {
    if (busy || !window.confirm(`Stop taking bookings for ${person.displayName}? Their existing appointments stay with them.`)) return;
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/appointments/staff/${encodeURIComponent(person.userId)}`);
      await load();
    } catch (e) {
      setErr(message(e, "Unable to remove this person."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="Booking staff" onClose={onClose} wide>
      <p className="mb-4 text-sm text-[var(--nx-muted)]">
        Add the people customers book with. Each person can have their own hours, services and time off.
        Once someone is added, free times come from their calendars and each booking goes to a free person.
      </p>
      {err && <p role="alert" className="mb-3 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2 text-sm nx-action-danger">{err}</p>}

      {!data ? (
        !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading booking staff…</p>
      ) : draft ? (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-[var(--nx-muted)]">Name customers see
              <input value={draft.displayName} maxLength={80} required onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} className={field} />
            </label>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Customers at the same time
              <input type="number" min={1} max={100} value={draft.capacity} onChange={(e) => setDraft({ ...draft, capacity: Number(e.target.value) })} className={field} />
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--nx-border)] px-3 text-sm">
            <input type="checkbox" className="size-4 shrink-0 accent-emerald-600" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
            Takes new bookings
          </label>

          <fieldset className="rounded-xl border border-[var(--nx-border)] px-3 pb-3 sm:px-4">
            <legend className="px-1 text-sm font-semibold">Services</legend>
            <p className="pb-2 text-xs text-[var(--nx-muted)]">Leave all unticked to take every service.</p>
            {activeServices.length === 0 ? <p className="text-xs text-[var(--nx-muted)]">No services yet.</p> : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {activeServices.map((s) => (
                  <label key={s.id} className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-emerald-600" checked={draft.serviceIds.includes(s.id)}
                      onChange={(e) => setDraft({ ...draft, serviceIds: e.target.checked ? [...draft.serviceIds, s.id] : draft.serviceIds.filter((id) => id !== s.id) })} />
                    {s.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset className="rounded-xl border border-[var(--nx-border)] px-3 pb-2 sm:px-4">
            <legend className="px-1 text-sm font-semibold">Working hours</legend>
            <div role="radiogroup" aria-label="Working hours" className="flex flex-wrap gap-4 py-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="hours" checked={!draft.ownHours} onChange={() => setDraft({ ...draft, ownHours: false })} />
                Same as business hours
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="hours" checked={draft.ownHours} onChange={() => setDraft({ ...draft, ownHours: true })} />
                Own hours
              </label>
            </div>
            {draft.ownHours && <WeekEditor weekly={draft.weekly} onChange={(weekly) => setDraft({ ...draft, weekly })} />}
          </fieldset>
          <p className="text-xs text-[var(--nx-muted)]">For leave or a day off, use Block time and choose this person.</p>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => { setDraft(null); setErr(null); }} className="nx-workspace-button min-h-10">Back</button>
            <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10">
              {busy ? "Saving…" : draft.isNew ? "Add person" : "Save"}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {data.unassignedUpcoming > 0 && data.staff.some((s) => s.active && s.memberActive) && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--nx-warning)]" />
              {data.unassignedUpcoming === 1 ? "1 upcoming booking has" : `${data.unassignedUpcoming} upcoming bookings have`} no person,
              so it doesn&apos;t block anyone&apos;s time. Assign a person in the list.
            </p>
          )}

          {data.staff.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--nx-border-strong)] p-4 text-center text-sm text-[var(--nx-muted)]">
              No booking staff yet. Bookings follow the business hours.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--nx-border)] rounded-xl border border-[var(--nx-border)]">
              {data.staff.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {person.displayName}
                      {!person.memberActive ? <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-800 dark:text-red-200">Not an active member</span>
                        : !person.active && <span className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-[11px] font-medium text-[var(--nx-muted)]">Paused</span>}
                    </p>
                    <p className="text-xs text-[var(--nx-muted)]">{staffSummary(person, serviceNames)}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={busy} onClick={() => edit(person)} className="nx-workspace-button min-h-9 gap-1.5 rounded-lg px-2.5 text-xs">
                      <Pencil aria-hidden="true" className="size-3.5" />Edit
                    </button>
                    <button type="button" disabled={busy} onClick={() => void remove(person)} className="nx-workspace-button nx-action-danger min-h-9 gap-1.5 rounded-lg px-2.5 text-xs">
                      <Trash2 aria-hidden="true" className="size-3.5" />Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 text-xs font-medium text-[var(--nx-muted)]">Add a team member
              <select value={adding} onChange={(e) => setAdding(e.target.value)} className={`${field} nx-workspace-select`}>
                <option value="">{available.length ? "Choose a person" : "Everyone is already added"}</option>
                {available.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}{m.id === currentUserId ? " (you)" : ""}{ROLE_LABELS[m.role] ? ` · ${ROLE_LABELS[m.role]}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" disabled={!adding || busy} onClick={add} className="nx-workspace-button nx-workspace-button-primary min-h-10 gap-1.5">
              <Plus aria-hidden="true" className="size-4" />Add
            </button>
          </div>
          <p className="text-xs text-[var(--nx-muted)]">Agents, team leads and admins can take bookings. Invite people in Team first.</p>
        </div>
      )}
    </Dialog>
  );
}
