"use client";

// Appointments → Availability, Block time, New appointment and the week view.
// The API enforces every rule; these forms only offer what it will accept.

import { useEffect, useMemo, useRef, useState } from "react";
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
export interface Slot { startsAt: string; localDate: string; localTime: string; remaining: number }
export interface BlockedTime { id: string; startsAt: string; endsAt: string; reason: string | null }
interface Service { id: string; name: string; durationMinutes: number; isActive: boolean }
interface ContactOption { id: string; name: string; phoneNumber: string }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Karachi", "Asia/Dhaka", "Asia/Kathmandu", "Asia/Colombo",
  "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "Africa/Nairobi", "UTC"];
const field = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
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

function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useDialog(open);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-2 py-1 text-xs">Close</button>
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

  useEffect(() => {
    if (!open) return;
    setErr(null);
    api.get<Availability>("/api/v1/appointments/availability").then(setForm).catch((e) => setErr(message(e, "Unable to load availability.")));
  }, [open]);

  const setDay = (i: number, change: Partial<WeeklyDay>) =>
    setForm((f) => f && { ...f, weekly: f.weekly.map((d, idx) => (idx === i ? { ...d, ...change } : d)) });
  const num = (key: keyof Availability) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => f && { ...f, [key]: Number(e.target.value) });

  async function save() {
    if (!form) return;
    setBusy(true);
    setErr(null);
    try {
      const { configured: _configured, ...body } = form;
      void _configured;
      const saved = await api.put<Availability>("/api/v1/appointments/availability", {
        ...body,
        weekly: body.weekly.map((d) => ({ open: d.open && d.ranges.length > 0, ranges: d.ranges })),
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
    <Dialog open={open} title="Availability" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">When customers can book, and how many at a time. The chatbot and booking page only offer what fits.</p>
      {err && <p role="alert" className="mb-3 rounded-md bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      {!form ? <p className="text-sm text-slate-500">Loading…</p> : (
        <div className="space-y-4">
          {!form.configured && (
            <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">Not saved yet: bookings are not limited until you save availability.</p>
          )}
          <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
            {form.weekly.map((day, i) => (
              <div key={DAYS[i]} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <label className="flex w-28 items-center gap-2 text-sm font-medium text-slate-700">
                  <input type="checkbox" checked={day.open} onChange={(e) => setDay(i, {
                    open: e.target.checked, ranges: e.target.checked && day.ranges.length === 0 ? [{ start: "10:00", end: "18:00" }] : day.ranges,
                  })} />
                  {DAYS[i]}
                </label>
                {!day.open ? <span className="text-xs text-slate-500">Closed</span> : (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    {day.ranges.map((r, ri) => (
                      <span key={ri} className="flex items-center gap-1">
                        <input type="time" aria-label={`${DAYS[i]} from`} value={r.start}
                          onChange={(e) => setDay(i, { ranges: day.ranges.map((x, xi) => (xi === ri ? { ...x, start: e.target.value } : x)) })}
                          className="rounded-md border border-slate-300 px-1 py-1 text-sm" />
                        <span className="text-slate-400">–</span>
                        <input type="time" aria-label={`${DAYS[i]} to`} value={r.end}
                          onChange={(e) => setDay(i, { ranges: day.ranges.map((x, xi) => (xi === ri ? { ...x, end: e.target.value } : x)) })}
                          className="rounded-md border border-slate-300 px-1 py-1 text-sm" />
                        {day.ranges.length > 1 && (
                          <button type="button" aria-label={`Remove ${DAYS[i]} hours ${ri + 1}`} className="text-xs text-red-700 underline"
                            onClick={() => setDay(i, { ranges: day.ranges.filter((_, xi) => xi !== ri) })}>Remove</button>
                        )}
                      </span>
                    ))}
                    {day.ranges.length < 4 && (
                      <button type="button" className="text-xs font-medium text-emerald-700 underline"
                        onClick={() => setDay(i, { ranges: [...day.ranges, { start: "17:00", end: "20:00" }] })}>Add hours</button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-600">Each appointment (minutes)
              <input type="number" min={5} max={480} value={form.slotMinutes} onChange={num("slotMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-slate-600">Customers at the same time
              <input type="number" min={1} max={100} value={form.capacity} onChange={num("capacity")} className={field} />
            </label>
            <label className="text-xs font-medium text-slate-600">Gap after each (minutes)
              <input type="number" min={0} max={240} value={form.bufferMinutes} onChange={num("bufferMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-slate-600">Earliest booking (minutes from now)
              <input type="number" min={0} max={10080} value={form.minNoticeMinutes} onChange={num("minNoticeMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-slate-600">Book up to (days ahead)
              <input type="number" min={1} max={365} value={form.horizonDays} onChange={num("horizonDays")} className={field} />
            </label>
            <label className="text-xs font-medium text-slate-600">Hold a chosen time (minutes)
              <input type="number" min={1} max={60} value={form.holdMinutes} onChange={num("holdMinutes")} className={field} />
            </label>
            <label className="text-xs font-medium text-slate-600">Time zone
              <select value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className={field}>
                {[...new Set([form.timezone, ...ZONES])].map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </label>
            <label className="col-span-2 text-xs font-medium text-slate-600">Default service (optional)
              <select value={form.defaultServiceId ?? ""} onChange={(e) => setForm({ ...form, defaultServiceId: e.target.value || null })} className={field}>
                <option value="">None</option>
                {services.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMinutes} min</option>)}
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={form.selfBookingEnabled} onChange={(e) => setForm({ ...form, selfBookingEnabled: e.target.checked })} />
            Customers can book themselves (WhatsApp chatbot and booking page)
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
            <button type="button" disabled={busy} onClick={save} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function BlockTimeDialog({ open, onClose, onSaved, timezone }: { open: boolean; onClose: () => void; onSaved: () => void; timezone: string }) {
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
    // The browser builds the instants; the API stores them as UTC.
    const startsAt = new Date(`${from}T${wholeDays ? "00:00" : fromTime}:00`);
    const endsAt = wholeDays ? new Date(new Date(`${end}T00:00:00`).getTime() + 86_400_000) : new Date(`${end}T${toTime}:00`);
    setBusy(true);
    try {
      await api.post("/api/v1/appointments/blocks", { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), reason: reason || undefined });
      onSaved();
      onClose();
      setFrom(""); setTo(""); setReason("");
    } catch (e) {
      setErr(message(e, "Unable to block this time."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="Block time" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">A holiday or a busy hour: nobody can book it. Existing bookings stay, so move or cancel them. Times use this browser&apos;s clock; availability uses {timezone}.</p>
      {err && <p role="alert" className="mb-3 rounded-md bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      <div className="space-y-3">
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
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">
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
  const [startsAt, setStartsAt] = useState("");
  const [manualTime, setManualTime] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setServiceId((current) => current || defaultServiceId || active[0]?.id || "");
  }, [open, defaultServiceId, active]);

  useEffect(() => {
    if (!open || !serviceId) return;
    setSlots(null);
    setStartsAt("");
    api.get<{ configured: boolean; slots: Slot[] }>(`/api/v1/appointments/slots?serviceId=${encodeURIComponent(serviceId)}&days=14`)
      .then((r) => { setSlots(r.slots); setConfigured(r.configured); })
      .catch((e) => setErr(message(e, "Unable to load free times.")));
  }, [open, serviceId]);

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
        ...(contact ? { contactId: contact.id } : { walkIn: { name: walkIn.name.trim(), phoneNumber: walkIn.phoneNumber.replace(/[\s-]/g, "") } }),
      });
      onSaved();
      onClose();
      setContact(null); setQuery(""); setWalkIn({ name: "", phoneNumber: "" }); setNotes(""); setStartsAt("");
    } catch (e) {
      setErr(message(e, "Unable to book this time."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="New appointment" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">Only free times are offered; a full time is refused.</p>
      {err && <p role="alert" className="mb-3 rounded-md bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      <div className="space-y-3">
        <label className="block text-xs font-medium text-slate-600">Service
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={field}>
            {active.length === 0 && <option value="">Add a service first</option>}
            {active.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMinutes} min</option>)}
          </select>
        </label>
        <div>
          <p className="text-xs font-medium text-slate-600">Customer</p>
          {contact ? (
            <p className="mt-1 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-sm">
              {contact.name} · {contact.phoneNumber}
              <button type="button" className="text-xs underline" onClick={() => setContact(null)}>Change</button>
            </p>
          ) : (
            <>
              <input aria-label="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or number" className={field} />
              {matches.length > 0 && (
                <ul className="mt-1 max-h-40 overflow-y-auto rounded-md border border-slate-200">
                  {matches.map((c) => (
                    <li key={c.id}><button type="button" className="block w-full px-2 py-1 text-left text-sm hover:bg-slate-50" onClick={() => setContact(c)}>{c.name} · {c.phoneNumber}</button></li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-slate-500">Or a walk-in customer:</p>
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Walk-in name" value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} placeholder="Name" className={field} />
                <input aria-label="Walk-in phone" value={walkIn.phoneNumber} onChange={(e) => setWalkIn({ ...walkIn, phoneNumber: e.target.value })} placeholder="+91 98100 00000" className={field} />
              </div>
            </>
          )}
        </div>
        <div>
          <p className="text-xs font-medium text-slate-600">Time</p>
          {!configured ? (
            <>
              <p className="mt-1 text-xs text-amber-800">Availability is not saved yet, so any time can be booked.</p>
              <input type="datetime-local" aria-label="Appointment time" value={manualTime} onChange={(e) => setManualTime(e.target.value)} className={field} />
            </>
          ) : slots === null ? <p className="mt-1 text-sm text-slate-500">Loading free times…</p>
            : byDay.length === 0 ? <p className="mt-1 text-sm text-slate-500">No free times in the next 14 days.</p> : (
              <div className="mt-1 max-h-56 space-y-2 overflow-y-auto">
                {byDay.map(([date, daySlots]) => (
                  <div key={date}>
                    <p className="text-xs font-semibold text-slate-700">{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {daySlots.map((s) => (
                        <button key={s.startsAt} type="button" aria-pressed={startsAt === s.startsAt} onClick={() => setStartsAt(s.startsAt)}
                          className={`rounded-md border px-2 py-1 text-xs ${startsAt === s.startsAt ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 hover:bg-slate-50"}`}>
                          {s.localTime}{s.remaining > 1 ? ` (${s.remaining})` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
        </div>
        <label className="block text-xs font-medium text-slate-600">Note (optional)
          <input value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className={field} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">
            {busy ? "Booking…" : "Book"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export interface WeekAppointment { id: string; scheduledAt: string; durationMinutes: number; status: string; contact: { name: string }; service: { name: string } }

/** Seven columns starting at `start` (local midnight), with bookings and blocked time per day. */
export function WeekView({ start, appointments, blocks }: { start: Date; appointments: WeekAppointment[]; blocks: BlockedTime[] }) {
  const days = Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  return (
    <div className="grid gap-2 sm:grid-cols-7">
      {days.map((day) => {
        const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
        const items = appointments
          .filter((a) => { const t = new Date(a.scheduledAt); return t >= day && t < next; })
          .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
        const dayBlocks = blocks.filter((b) => new Date(b.startsAt) < next && new Date(b.endsAt) > day);
        return (
          <section key={day.toISOString()} className="min-h-28 rounded-lg border border-slate-200 bg-white p-2">
            <h3 className="text-xs font-semibold text-slate-700">{day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</h3>
            {dayBlocks.map((b) => (
              <p key={b.id} className="mt-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">Blocked{b.reason ? ` · ${b.reason}` : ""}</p>
            ))}
            {items.length === 0 && dayBlocks.length === 0 && <p className="mt-1 text-[11px] text-slate-400">No bookings</p>}
            {items.map((a) => (
              <p key={a.id} className={`mt-1 rounded px-1.5 py-0.5 text-[11px] ${a.status === "CANCELLED" ? "bg-slate-50 text-slate-400 line-through" : "bg-emerald-50 text-emerald-800"}`}>
                {new Date(a.scheduledAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} · {a.contact.name} · {a.service.name}
              </p>
            ))}
          </section>
        );
      })}
    </div>
  );
}
