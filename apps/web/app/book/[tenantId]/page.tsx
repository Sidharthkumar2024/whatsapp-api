"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { API_BASE } from "../../../src/lib/api";
import { PUBLIC_BRAND } from "../../../src/lib/brand";
import { peopleForService } from "../../../src/lib/bookingStaff";
import { applyBookingLink, readBookingLink } from "../../../src/lib/bookingLinks";

interface TenantPublic {
  id: string;
  name: string;
  logoUrl: string | null;
  brandColors: string | null;
}

interface Service {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  priceInPaisa: number;
}

interface PublicAvailability { configured: boolean; timezone: string }
interface BookingSlot { startsAt: string; localDate: string; localTime: string }
/** ADR-091: a bookable person (public id; empty serviceIds = every service). */
interface PublicStaff { id: string; name: string; serviceIds: string[] }

function dateAt(instant: Date, timeZone: string) {
  return instant.toLocaleDateString("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
}

interface Colors {
  primary?: string;
  secondary?: string;
  accent?: string;
}

function parseColors(raw: string | null): Colors {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Colors;
  } catch {
    return {};
  }
}

function formatPrice(paisa: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(paisa / 100);
}

// Round a date up to the next 15-minute slot in local time, +1h from now.
function defaultSlotIso(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function PublicBookingPage() {
  const params = useParams<{ tenantId: string }>();
  const tenantId = params?.tenantId;

  const [tenant, setTenant] = useState<TenantPublic | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [availability, setAvailability] = useState<PublicAvailability | null>(null);
  const [staff, setStaff] = useState<PublicStaff[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  // Booking links (?service= / ?person=): a fixed person, and whether the
  // business has booking staff at all (times then come from their calendars).
  const [lockedPerson, setLockedPerson] = useState("");
  const [hasStaff, setHasStaff] = useState(false);
  const [staleLink, setStaleLink] = useState(false);
  const [scheduledAtLocal, setScheduledAtLocal] = useState(defaultSlotIso);
  const [slotDate, setSlotDate] = useState("");
  const [selectedSlot, setSelectedSlot] = useState("");
  const [slotRetry, setSlotRetry] = useState(0);
  const [slotResult, setSlotResult] = useState<{ key: string; slots: BookingSlot[]; error?: string } | null>(null);
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [reviewRequestOptIn, setReviewRequestOptIn] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    scheduledAt: string;
    serviceName: string;
    staffName: string | null;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/public/booking/${encodeURIComponent(tenantId)}`, { signal: controller.signal });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || !json.success) {
          setLoadErr(json.error?.message ?? "Could not load booking page.");
          return;
        }
        const allStaff: PublicStaff[] = Array.isArray(json.data.staff) ? json.data.staff : [];
        const link = applyBookingLink(json.data.services as Service[], allStaff, readBookingLink(window.location.search));
        setTenant(json.data.tenant);
        setServices(link.services);
        setAvailability(json.data.availability ?? null);
        setStaff(link.staff);
        setHasStaff(allStaff.length > 0);
        setStaffId(link.personId);
        setLockedPerson(link.personId);
        setStaleLink(link.stale);
        if (link.services.length > 0) {
          setServiceId(link.services[0].id);
        }
      } catch {
        if (!controller.signal.aborted) setLoadErr("Network error. Try again in a moment.");
      }
    })();
    return () => controller.abort();
  }, [tenantId]);

  // With booking staff, times always come from their calendars.
  const useSlots = availability?.configured === true || hasStaff;
  const timezone = availability?.timezone ?? "UTC";
  const workspaceToday = useSlots ? dateAt(new Date(), timezone) : "";
  const day = slotDate || workspaceToday;
  const people = peopleForService(staff, serviceId);
  const slotKey = `${tenantId}:${serviceId}:${staffId}:${day}:${slotRetry}`;
  const currentSlots = slotResult?.key === slotKey ? slotResult : null;
  const slots = currentSlots?.slots ?? [];

  useEffect(() => {
    if (!tenantId || !useSlots || !serviceId || !day) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ serviceId, from: day, days: "1", ...(staffId ? { staffId } : {}) });
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/public/booking/${encodeURIComponent(tenantId)}/slots?${query}`, { signal: controller.signal });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || !json.success) {
          setSlotResult({ key: slotKey, slots: [], error: json.error?.message ?? "Could not load available times." });
          return;
        }
        const matches = (json.data.slots as BookingSlot[]).filter((slot) => slot.localDate === day);
        setSlotResult({ key: slotKey, slots: matches });
      } catch {
        if (!controller.signal.aborted) setSlotResult({ key: slotKey, slots: [], error: "Could not load available times." });
      }
    })();
    return () => controller.abort();
  }, [tenantId, useSlots, serviceId, staffId, day, slotKey]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (useSlots && !slots.some(({ startsAt }) => startsAt === selectedSlot)) return;
    setError(null);
    setSubmitting(true);
    try {
      const scheduledAtIso = useSlots ? selectedSlot : new Date(scheduledAtLocal).toISOString();
      const res = await fetch(`${API_BASE}/public/booking/${encodeURIComponent(tenantId ?? "")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId,
          scheduledAt: scheduledAtIso,
          name: name.trim(),
          phoneNumber: phoneNumber.trim(),
          email: email.trim() || undefined,
          notes: notes.trim() || undefined,
          reviewRequestOptIn,
          ...(staffId ? { staffId } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (res.status === 409 && useSlots) {
          setSelectedSlot("");
          setSlotRetry((current) => current + 1);
        }
        setError(json.error?.message ?? "Booking failed. Please try again.");
        return;
      }
      setConfirmation({
        scheduledAt: json.data.scheduledAt,
        serviceName: json.data.serviceName,
        staffName: typeof json.data.staffName === "string" ? json.data.staffName : null,
        message: json.data.message,
      });
    } catch {
      setError("Network error. Try again in a moment.");
    } finally {
      setSubmitting(false);
    }
  }

  const colors = parseColors(tenant?.brandColors ?? null);
  const primary = colors.primary ?? "#10B981";
  const secondary = colors.secondary ?? "#1E293B";

  if (loadErr) {
    return (
      <div className="flex min-h-full items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="text-lg font-semibold">Booking page not available</h1>
          <p className="mt-2 text-sm text-slate-600">{loadErr}</p>
        </div>
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-slate-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="min-h-full bg-slate-50">
      <header
        className="px-6 py-10 text-center text-white"
        style={{ background: secondary }}
      >
        {tenant.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={tenant.logoUrl}
            alt={tenant.name}
            className="mx-auto mb-3 h-14 w-14 rounded-md bg-white object-contain p-1"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        ) : (
          <div
            className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-md text-xl font-bold"
            style={{ background: primary, color: "white" }}
          >
            {tenant.name.charAt(0).toUpperCase()}
          </div>
        )}
        <h1 className="text-2xl font-semibold">{tenant.name}</h1>
        <p className="mt-1 text-sm text-slate-300">Book your appointment online</p>
      </header>

      <main className="mx-auto max-w-2xl px-6 py-10">
        {confirmation ? (
          <div className="rounded-xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
            <div
              className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full text-white"
              style={{ background: primary }}
            >
              ✓
            </div>
            <h2 className="text-xl font-semibold">Booking received</h2>
            <p className="mt-2 text-sm text-slate-600">{confirmation.message}</p>
            <div className="mt-6 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="font-medium">{confirmation.serviceName}{confirmation.staffName ? ` with ${confirmation.staffName}` : ""}</div>
              <div className="mt-1 text-slate-600">
                {new Date(confirmation.scheduledAt).toLocaleString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  hour: "numeric",
                  minute: "2-digit",
                  ...(useSlots ? { timeZone: timezone, timeZoneName: "short" as const } : {}),
                })}
              </div>
            </div>
          </div>
        ) : services.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {tenant.name} hasn't published any services yet. Check back soon.
          </div>
        ) : (
          <form
            onSubmit={submit}
            className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            {staleLink && (
              <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Part of this booking link is no longer offered, so all available choices are shown.
              </p>
            )}
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Service
              </label>
              <div className="mt-2 space-y-2">
                {services.map((s) => (
                  <label
                    key={s.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm transition-colors ${
                      serviceId === s.id
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="service"
                      checked={serviceId === s.id}
                      onChange={() => {
                        setServiceId(s.id); setSelectedSlot(""); setError(null);
                        // Keep the chosen person only if they do the new service.
                        if (staffId && !peopleForService(staff, s.id).some((p) => p.id === staffId)) setStaffId("");
                      }}
                      className="mt-1"
                    />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{s.name}</span>
                        <span className="text-sm font-medium" style={{ color: primary }}>
                          {formatPrice(s.priceInPaisa)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {s.durationMinutes} min
                        {s.description ? ` · ${s.description}` : ""}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {useSlots ? (
              <div className="space-y-3">
                {lockedPerson && people.length > 0 ? (
                  <p className="text-sm font-medium text-slate-700">With <span className="font-semibold">{people.find((p) => p.id === lockedPerson)?.name}</span></p>
                ) : people.length > 0 && (
                  <label className="block text-sm font-medium text-slate-700">
                    With
                    <select value={staffId} onChange={(event) => { setStaffId(event.target.value); setSelectedSlot(""); setError(null); }}
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                      <option value="">Anyone available</option>
                      {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                    </select>
                  </label>
                )}
                <label className="block text-sm font-medium text-slate-700">
                  Date
                  <input type="date" required min={workspaceToday} value={day} onChange={(event) => {
                    setSlotDate(event.target.value); setSelectedSlot(""); setError(null);
                  }} className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Available time
                  <select required value={selectedSlot} onChange={(event) => setSelectedSlot(event.target.value)} disabled={!slots.length}
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100">
                    <option value="">Choose a time</option>
                    {slots.map((slot) => <option key={slot.startsAt} value={slot.startsAt}>{slot.localTime}</option>)}
                  </select>
                </label>
                <p className="text-xs text-slate-600">Times shown in {timezone}.</p>
                {!currentSlots && <p role="status" className="text-sm text-slate-600">Loading available times…</p>}
                {currentSlots?.error && <p role="alert" className="text-sm text-red-700">{currentSlots.error} <button type="button" className="underline" onClick={() => setSlotRetry((current) => current + 1)}>Retry</button></p>}
                {currentSlots && !currentSlots.error && !slots.length && <p role="status" className="text-sm text-slate-600">No times available on this date. Choose another day.</p>}
              </div>
            ) : (
              <label className="block text-sm font-medium text-slate-700">
                Date &amp; time
                <input
                  type="datetime-local"
                  required
                  value={scheduledAtLocal}
                  onChange={(e) => setScheduledAtLocal(e.target.value)}
                  min={defaultSlotIso()}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </label>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="booking-name" className="block text-sm font-medium text-slate-700">
                  Your name
                </label>
                <input
                  id="booking-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="booking-phone" className="block text-sm font-medium text-slate-700">
                  WhatsApp number
                </label>
                <input
                  id="booking-phone"
                  required
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+919876543210"
                  pattern="^\+?[1-9]\d{6,14}$"
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="booking-email" className="block text-sm font-medium text-slate-700">
                Email (optional)
              </label>
              <input
                id="booking-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="booking-notes" className="block text-sm font-medium text-slate-700">
                Notes (optional)
              </label>
              <textarea
                id="booking-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Anything we should know?"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={reviewRequestOptIn}
                onChange={(e) => setReviewRequestOptIn(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
              />
              <span>
                <strong className="block text-slate-900">WhatsApp review follow-up (optional)</strong>
                After my completed visit, {tenant.name} may send me one WhatsApp message with its review link. I can opt out anytime.
              </span>
            </label>

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !serviceId || (useSlots && !slots.some(({ startsAt }) => startsAt === selectedSlot))}
              className="w-full rounded-md px-5 py-3 text-sm font-medium text-white disabled:opacity-60"
              style={{ background: primary }}
            >
              {submitting ? "Booking…" : "Book appointment"}
            </button>

            <p className="text-center text-[11px] text-slate-500">
              You'll get a WhatsApp confirmation once {tenant.name} confirms.
            </p>
          </form>
        )}
      </main>

      <footer className="py-6 text-center text-[11px] text-slate-400">
        Powered by {PUBLIC_BRAND}
      </footer>
    </div>
  );
}
