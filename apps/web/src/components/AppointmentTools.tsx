"use client";

// Appointments → Availability, Block time, New appointment and the week view.
// The API enforces every rule; these forms only offer what it will accept.

import { phoneLabel } from "../lib/contactIdentity";
import { useEffect, useMemo, useRef, useState } from "react";
import { Clock3, Plus, X } from "lucide-react";
import { api, ApiClientError } from "../lib/api";

export interface TimeRange { start: string; end: string }
export interface WeeklyDay { open: boolean; ranges: TimeRange[] }
export interface Availability {
  configured: boolean;
  selfBookingEnabled: boolean;
  timezone: string;
  weekly: WeeklyDay[];
  slotMinutes: number;
  capacity: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  horizonDays: number;
  holdMinutes: number;
  defaultServiceId: string | null;
}
export interface Slot { startsAt: string; localDate: string; localTime: string; remaining: number; staffUserIds?: string[] }
/** staffUserId: one person's time off (ADR-091); null = the whole business. */
export interface BlockedTime { id: string; startsAt: string; endsAt: string; reason: string | null; staffUserId?: string | null }
/** A bookable person as the slots endpoint returns them. */
export interface SlotStaff { id: string; userId: string; displayName: string }
interface Service { id: string; name: string; durationMinutes: number; isActive: boolean }
interface ContactOption { id: string; name: string; phoneNumber: string }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Karachi", "Asia/Dhaka", "Asia/Kathmandu", "Asia/Colombo",
  "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "Africa/Nairobi", "UTC"];
const field = "nx-workspace-field mt-1 block min-h-10 w-full rounded-lg";
const selectField = `${field} nx-workspace-select`;
const message = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

function useDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

export function Dialog({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useDialog(open);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}
      className={`m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 ${wide ? "max-w-3xl p-4 sm:p-5" : "max-w-xl p-5"}`}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="nx-workspace-button"><X aria-hidden="true" className="h-4 w-4" /></button>
      </div>
      {open && children}
    </dialog>
  );
}

export function AvailabilityDialog({ open, onClose, onSaved, services }: {
  open: boolean; onClose: () => void; onSaved: (a: Availability) => void; services: Service[];
}) {
  const [form, setForm] = useState<Availability | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setErr(null);
    setForm(null);
    void api.get<Availability>("/api/v1/appointments/availability", { signal: controller.signal })
      .then((settings) => { if (!controller.signal.aborted) setForm(settings); })
      .catch((error) => { if (!controller.signal.aborted) setErr(message(error, "Unable to load availability.")); });
    return () => controller.abort();
  }, [open, loadAttempt]);

  const setDay = (i: number, change: Partial<WeeklyDay>) =>
    setForm((f) => f && { ...f, weekly: f.weekly.map((d, idx) => (idx === i ? { ...d, ...change } : d)) });
  const num = (key: "slotMinutes" | "capacity" | "bufferMinutes" | "minNoticeMinutes" | "horizonDays" | "holdMinutes") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => f && { ...f, [key]: Number(e.target.value) });

  async function save() {
    if (!form || busy) return;
    for (const [index, day] of form.weekly.entries()) {
      if (!day.open) continue;
      const ranges = [...day.ranges].sort((a, b) => a.start.localeCompare(b.start));
      if (ranges.some(({ start, end }) => !start || !end || start >= end)) {
        setErr(`${DAYS[index]} needs an end time after each start time.`);
        return;
      }
      if (ranges.some(({ start }, rangeIndex) => rangeIndex > 0 && start < ranges[rangeIndex - 1].end)) {
        setErr(`${DAYS[index]} hours overlap. Adjust the times before saving.`);
        return;
      }
    }
    setBusy(true);
    setErr(null);
    try {
      const { configured: _configured, ...body } = form;
      void _configured;
      const saved = await api.put<Availability>("/api/v1/appointments/availability", {
        ...body,
        weekly: body.weekly.map((d) => ({
          open: d.open && d.ranges.length > 0,
          ranges: d.open ? d.ranges : d.ranges.filter(({ start, end }) => start && end && start < end),
        })),
      });
      onSaved(saved);
      onClose();
    } catch (e) {
      setErr(message(e, "Unable to save availability."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="Availability" onClose={onClose} wide>
      <p className="mb-4 text-sm text-[var(--nx-muted)]">Set weekly hours and booking limits for your booking page and chatbot.</p>
      {!form ? (
        err ? <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{err}</p>
          <button type="button" className="nx-workspace-button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Retry</button>
        </div> : <p role="status" className="text-sm text-[var(--nx-muted)]">Loading availability…</p>
      ) : (
        <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          {!form.configured && (
            <p className="rounded-xl bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">Save availability to restrict bookings to your schedule.</p>
          )}
          <fieldset className="min-w-0 rounded-xl border border-[var(--nx-border)] px-3 pb-2 sm:px-4">
            <legend className="px-1 text-sm font-semibold">Weekly hours</legend>
            <p className="flex items-center gap-1.5 py-2 text-xs text-[var(--nx-muted)]"><Clock3 aria-hidden="true" className="size-4" />{form.timezone}</p>
            {form.weekly.map((day, i) => (
              <div key={DAYS[i]} className="grid min-w-0 gap-2 border-t border-[var(--nx-border)] py-2.5 sm:grid-cols-[8.75rem_minmax(0,1fr)]">
                <label className="relative flex min-h-9 w-fit cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" role="switch" className="peer sr-only" checked={day.open} onChange={(e) => setDay(i, {
                    open: e.target.checked, ranges: e.target.checked && day.ranges.length === 0 ? [{ start: "10:00", end: "18:00" }] : day.ranges,
                  })} />
                  <span aria-hidden="true" className="relative h-5 w-9 shrink-0 rounded-full bg-[#6a7b74] transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[#197f5d] peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ag-green-strong)]" />
                  {DAYS[i]}
                </label>
                {!day.open ? <span className="self-center text-xs text-[var(--nx-muted)]">Closed</span> : (
                  <div className="min-w-0 space-y-2">
                    {day.ranges.map((r, ri) => (
                      <div key={ri} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-1.5 sm:gap-2">
                        <label className="min-w-0 text-xs font-medium text-[var(--nx-muted)]">From
                          <input type="time" required aria-label={`${DAYS[i]} from${ri ? ` ${ri + 1}` : ""}`} value={r.start}
                            onChange={(e) => setDay(i, { ranges: day.ranges.map((x, xi) => (xi === ri ? { ...x, start: e.target.value } : x)) })}
                            className="nx-workspace-field mt-1 block w-full px-1.5 sm:px-3" />
                        </label>
                        <label className="min-w-0 text-xs font-medium text-[var(--nx-muted)]">To
                          <input type="time" required aria-label={`${DAYS[i]} to${ri ? ` ${ri + 1}` : ""}`} value={r.end}
                            onChange={(e) => setDay(i, { ranges: day.ranges.map((x, xi) => (xi === ri ? { ...x, end: e.target.value } : x)) })}
                            className="nx-workspace-field mt-1 block w-full px-1.5 sm:px-3" />
                        </label>
                        {day.ranges.length > 1 && (
                          <button type="button" aria-label={`Remove ${DAYS[i]} hours ${ri + 1}`} className="nx-workspace-button size-9 !px-0"
                            onClick={() => setDay(i, { ranges: day.ranges.filter((_, xi) => xi !== ri) })}><X aria-hidden="true" className="size-4" /></button>
                        )}
                      </div>
                    ))}
                    {day.ranges.length < 4 && (
                      <button type="button" className="nx-workspace-button text-xs"
                        onClick={() => setDay(i, { ranges: [...day.ranges, { start: "", end: "" }] })}>
                        <Plus aria-hidden="true" className="size-4" />Add hours
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </fieldset>
          <fieldset className="grid min-w-0 grid-cols-2 gap-3 rounded-xl border border-[var(--nx-border)] px-3 pb-3 pt-2 sm:grid-cols-3 sm:px-4">
            <legend className="px-1 text-sm font-semibold">Booking rules</legend>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Each appointment (minutes)
              <input type="number" min={5} max={480} value={form.slotMinutes} onChange={num("slotMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Customers at the same time
              <input type="number" min={1} max={100} value={form.capacity} onChange={num("capacity")} className={field} />
            </label>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Gap after each (minutes)
              <input type="number" min={0} max={240} value={form.bufferMinutes} onChange={num("bufferMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Earliest booking (minutes from now)
              <input type="number" min={0} max={10080} value={form.minNoticeMinutes} onChange={num("minNoticeMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Book up to (days ahead)
              <input type="number" min={1} max={365} value={form.horizonDays} onChange={num("horizonDays")} className={field} />
            </label>
            <label className="text-xs font-medium text-[var(--nx-muted)]">Hold a chosen time (minutes)
              <input type="number" min={1} max={60} value={form.holdMinutes} onChange={num("holdMinutes")} className={field} />
            </label>
            <label className="col-span-2 text-xs font-medium text-[var(--nx-muted)] sm:col-span-1">Time zone
              <select value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className={selectField}>
                {[...new Set([form.timezone, ...ZONES])].map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </label>
            <label className="col-span-2 text-xs font-medium text-[var(--nx-muted)]">Default service (optional)
              <select value={form.defaultServiceId ?? ""} onChange={(e) => setForm({ ...form, defaultServiceId: e.target.value || null })} className={selectField}>
                <option value="">None</option>
                {services.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMinutes} min</option>)}
              </select>
            </label>
          </fieldset>
          <label className="flex min-h-10 items-center gap-2 rounded-xl border border-[var(--nx-border)] px-3 text-sm">
            <input type="checkbox" className="size-4 shrink-0 accent-emerald-600" checked={form.selfBookingEnabled} onChange={(e) => setForm({ ...form, selfBookingEnabled: e.target.checked })} />
            Allow customers to book from WhatsApp and the booking page
          </label>
          <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 border-t border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 sm:-bottom-5 sm:-mx-5 sm:-mb-5 sm:px-5">
            {err && <p role="alert" className="mb-2 text-sm text-rose-700 dark:text-rose-300">{err}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={onClose} className="nx-workspace-button min-h-10">Cancel</button>
              <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10">
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function BlockTimeDialog({ open, onClose, onSaved, timezone, people = [] }: {
  open: boolean; onClose: () => void; onSaved: () => void; timezone: string;
  /** Booking staff (ADR-091); empty = blocks always close the business. */
  people?: Array<{ userId: string; name: string }>;
}) {
  const [who, setWho] = useState("");
  const [wholeDays, setWholeDays] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [fromTime, setFromTime] = useState("13:00");
  const [toTime, setToTime] = useState("14:00");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setErr(null);
    if (!from) return setErr("Choose a start date.");
    const end = to || from;
    if (end < from || (!wholeDays && (!fromTime || !toTime || (end === from && toTime <= fromTime)))) {
      return setErr("Choose an end time after the start.");
    }
    setBusy(true);
    try {
      await api.post("/api/v1/appointments/blocks", {
        from, through: end, ...(wholeDays ? {} : { startTime: fromTime, endTime: toTime }), reason: reason || undefined,
        ...(who ? { staffUserId: who } : {}),
      });
      onSaved();
      onClose();
      setFrom(""); setTo(""); setReason(""); setWho("");
    } catch (e) {
      setErr(message(e, "Unable to block this time."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="Block time" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">Block a holiday or a busy hour in {timezone}. Existing bookings stay on the calendar.</p>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      <div className="space-y-3">
        {people.length > 0 && (
          <label className="block text-xs font-medium text-slate-600">Who
            <select value={who} onChange={(e) => setWho(e.target.value)} className={selectField}>
              <option value="">Everyone (close the business)</option>
              {people.map((p) => <option key={p.userId} value={p.userId}>{p.name} only</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={wholeDays} onChange={(e) => setWholeDays(e.target.checked)} /> Whole days
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-medium text-slate-600">From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
          </label>
          <label className="text-xs font-medium text-slate-600">To (including)
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={field} />
          </label>
          {!wholeDays && (
            <>
              <label className="text-xs font-medium text-slate-600">Start time
                <input type="time" value={fromTime} onChange={(e) => setFromTime(e.target.value)} className={field} />
              </label>
              <label className="text-xs font-medium text-slate-600">End time
                <input type="time" value={toTime} onChange={(e) => setToTime(e.target.value)} className={field} />
              </label>
            </>
          )}
        </div>
        <label className="block text-xs font-medium text-slate-600">Reason (optional)
          <input value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="Diwali, staff training…" className={field} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="nx-workspace-button min-h-10 rounded-xl px-4">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">
            {busy ? "Saving…" : "Block"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function NewAppointmentDialog({ open, onClose, onSaved, services, defaultServiceId }: {
  open: boolean; onClose: () => void; onSaved: () => void; services: Service[]; defaultServiceId: string | null;
}) {
  const active = useMemo(() => services.filter((s) => s.isActive), [services]);
  const [serviceId, setServiceId] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<ContactOption[]>([]);
  const [contact, setContact] = useState<ContactOption | null>(null);
  const [walkIn, setWalkIn] = useState({ name: "", phoneNumber: "" });
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [configured, setConfigured] = useState(true);
  /** ADR-091: people who do this service; "" = anyone free. */
  const [people, setPeople] = useState<SlotStaff[]>([]);
  const [withUserId, setWithUserId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [manualTime, setManualTime] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setServiceId(current => active.some(service => service.id === current)
      ? current : active.find(service => service.id === defaultServiceId)?.id ?? active[0]?.id ?? "");
  }, [open, defaultServiceId, active]);

  useEffect(() => {
    if (!open || !serviceId) return;
    const controller = new AbortController();
    setSlots(null);
    setErr(null);
    setStartsAt("");
    const person = withUserId ? `&staffUserId=${encodeURIComponent(withUserId)}` : "";
    api.get<{ configured: boolean; slots: Slot[]; staff?: SlotStaff[]; staffMode?: boolean }>(`/api/v1/appointments/slots?serviceId=${encodeURIComponent(serviceId)}&days=14${person}`, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const staff = result.staff ?? [];
        // The chosen person doesn't do this service: go back to anyone free.
        if (withUserId && !staff.some((p) => p.userId === withUserId)) { setWithUserId(""); return; }
        setPeople(staff);
        setSlots(result.slots);
        setConfigured(result.configured || result.staffMode === true);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setSlots([]);
        setConfigured(true);
        setErr(message(error, "Unable to load free times."));
      });
    return () => controller.abort();
  }, [open, serviceId, withUserId]);

  useEffect(() => {
    if (!open || query.trim().length < 2) { setMatches([]); return; }
    const t = setTimeout(() => {
      api.get<ContactOption[]>(`/api/v1/contacts?limit=8&search=${encodeURIComponent(query.trim())}`).then(setMatches).catch(() => setMatches([]));
    }, 250);
    return () => clearTimeout(t);
  }, [open, query]);

  const byDay = useMemo(() => {
    const groups = new Map<string, Slot[]>();
    for (const s of slots ?? []) groups.set(s.localDate, [...(groups.get(s.localDate) ?? []), s]);
    return [...groups.entries()];
  }, [slots]);

  async function save() {
    setErr(null);
    const when = configured ? startsAt : manualTime ? new Date(manualTime).toISOString() : "";
    if (!serviceId) return setErr("Choose a service.");
    if (!when) return setErr("Choose a time.");
    if (!contact && !(walkIn.name.trim() && walkIn.phoneNumber.trim())) return setErr("Choose a contact or enter the walk-in customer's name and phone.");
    setBusy(true);
    try {
      await api.post("/api/v1/appointments", {
        serviceId, scheduledAt: when, notes: notes || undefined,
        ...(withUserId ? { assignedAgentId: withUserId } : {}),
        ...(contact ? { contactId: contact.id } : { walkIn: { name: walkIn.name.trim(), phoneNumber: walkIn.phoneNumber.replace(/[\s-]/g, "") } }),
      });
      onSaved();
      onClose();
      setContact(null); setQuery(""); setWalkIn({ name: "", phoneNumber: "" }); setNotes(""); setStartsAt(""); setWithUserId("");
    } catch (e) {
      setErr(message(e, "Unable to book this time."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="New appointment" onClose={onClose}>
      <p className="mb-3 text-sm text-[var(--nx-muted)]">Only free times are offered; a full time is refused.</p>
      {err && <p role="alert" className="mb-3 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2 text-sm nx-action-danger">{err}</p>}
      <div className="space-y-3">
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Service
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={selectField}>
            {active.length === 0 && <option value="">Add a service first</option>}
            {active.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMinutes} min</option>)}
          </select>
        </label>
        {(people.length > 0 || withUserId) && (
          <label className="block text-xs font-medium text-[var(--nx-muted)]">With
            <select value={withUserId} onChange={(e) => setWithUserId(e.target.value)} className={selectField}>
              <option value="">Anyone free (fairest share)</option>
              {people.map((p) => <option key={p.userId} value={p.userId}>{p.displayName}</option>)}
            </select>
          </label>
        )}
        <div>
          <p className="text-xs font-medium text-[var(--nx-muted)]">Customer</p>
          {contact ? (
            <p className="mt-1 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-sm">
              {contact.name} · {phoneLabel(contact.phoneNumber)}
              <button type="button" className="nx-workspace-button rounded-lg text-xs" onClick={() => setContact(null)}>Change</button>
            </p>
          ) : (
            <>
              <input aria-label="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or number" className={field} />
              {matches.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-y-auto rounded-md border border-slate-200">
                  {matches.map((c) => (
                    <li key={c.id}><button type="button" className="block w-full px-2 py-1 text-left text-sm hover:bg-slate-50" onClick={() => setContact(c)}>{c.name} · {phoneLabel(c.phoneNumber)}</button></li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-[var(--nx-muted)]">Or a walk-in customer:</p>
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Walk-in name" value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} placeholder="Name" className={field} />
                <input aria-label="Walk-in phone" value={walkIn.phoneNumber} onChange={(e) => setWalkIn({ ...walkIn, phoneNumber: e.target.value })} placeholder="+91 98100 00000" className={field} />
              </div>
            </>
          )}
        </div>
        <div>
          <p className="text-xs font-medium text-[var(--nx-muted)]">Time</p>
          {!configured ? (
            <>
              <p className="mt-1 text-xs text-amber-800">Availability is not saved yet, so any time can be booked.</p>
              <input type="datetime-local" aria-label="Appointment time" value={manualTime} onChange={(e) => setManualTime(e.target.value)} className={field} />
            </>
          ) : slots === null ? <p className="mt-1 text-sm text-[var(--nx-muted)]">Loading free times…</p>
            : byDay.length === 0 ? <p className="mt-1 text-sm text-[var(--nx-muted)]">No free times in the next 14 days.</p> : (
              <div className="mt-1 max-h-56 space-y-2 overflow-y-auto">
                {byDay.map(([date, daySlots]) => (
                  <div key={date}>
                    <p className="text-xs font-semibold text-[var(--nx-text)]">{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {daySlots.map((s) => (
                        <button key={s.startsAt} type="button" aria-pressed={startsAt === s.startsAt} onClick={() => setStartsAt(s.startsAt)}
                          className={`nx-workspace-button min-h-9 rounded-lg px-3 text-xs ${startsAt === s.startsAt ? "nx-workspace-button-primary" : ""}`}>
                          {s.localTime}{s.remaining > 1 ? ` (${s.remaining})` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
        </div>
        <label className="block text-xs font-medium text-[var(--nx-muted)]">Note (optional)
          <input value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className={field} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="nx-workspace-button rounded-lg">Cancel</button>
          <button type="button" disabled={busy || !serviceId || (configured ? !startsAt : !manualTime)} onClick={save} className="nx-workspace-button nx-workspace-button-primary rounded-lg">
            {busy ? "Booking…" : "Book"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export interface WeekAppointment {
  id: string; scheduledAt: string; durationMinutes: number; status: string; contact: { name: string }; service: { name: string };
  assignedAgent?: { name: string } | null;
}

export function appointmentDateAt(instant: Date, timeZone: string) {
  return instant.toLocaleDateString("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
}

export function moveAppointmentDate(date: string, days: number) {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function AppointmentCalendar({ start, count, timezone, appointments, blocks, staffNames }: {
  start: string; count: number; timezone: string; appointments: WeekAppointment[]; blocks: BlockedTime[];
  /** ADR-091: names for one person's time off. */
  staffNames?: ReadonlyMap<string, string>;
}) {
  const days = Array.from({ length: count }, (_, index) => moveAppointmentDate(start, index));
  return (
    <div className={count === 7 ? "grid gap-2 sm:grid-cols-7" : "grid gap-2"}>
      {days.map((day) => {
        const items = appointments
          .filter((appointment) => appointmentDateAt(new Date(appointment.scheduledAt), timezone) === day)
          .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
        const dayBlocks = blocks.filter((block) => appointmentDateAt(new Date(block.startsAt), timezone) <= day &&
          appointmentDateAt(new Date(Date.parse(block.endsAt) - 1), timezone) >= day);
        return (
          <section key={day} className="min-h-28 rounded-lg border border-slate-200 bg-white p-2">
            <h3 className="text-xs font-semibold text-[var(--nx-text)]">{new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })}</h3>
            {dayBlocks.map((b) => (
              <p key={b.id} className="mt-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-[var(--nx-muted)]">
                {b.staffUserId ? `${staffNames?.get(b.staffUserId) ?? "Staff"} off` : "Blocked"}{b.reason ? ` · ${b.reason}` : ""}
              </p>
            ))}
            {items.length === 0 && dayBlocks.length === 0 && <p className="mt-1 text-[11px] text-slate-400">No bookings</p>}
            {items.map((a) => (
              <p key={a.id} className={`mt-1 rounded px-1.5 py-0.5 text-[11px] ${a.status === "CANCELLED" ? "bg-slate-50 text-slate-400 line-through" : "bg-emerald-50 text-emerald-800"}`}>
                {new Date(a.scheduledAt).toLocaleTimeString(undefined, { timeZone: timezone, hour: "2-digit", minute: "2-digit" })} · {a.contact.name} · {a.service.name}
                {a.assignedAgent ? ` · ${a.assignedAgent.name}` : ""}
              </p>
            ))}
          </section>
        );
      })}
    </div>
  );
}
