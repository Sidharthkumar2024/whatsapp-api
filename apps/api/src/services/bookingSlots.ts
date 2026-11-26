/**
 * Free-slot engine for appointments. Pure: callers pass settings and the
 * bookings, blocks and holds that already exist; nothing here reads the
 * database, so every rule is unit-tested.
 */

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface TimeRange {
  start: string; // HH:MM
  end: string; // HH:MM, after start
}

export interface WeeklyDay {
  open: boolean;
  ranges: TimeRange[];
}

export interface AvailabilitySettings {
  timezone: string;
  weekly: WeeklyDay[]; // 7 entries, Sunday first
  slotMinutes: number;
  capacity: number;
  bufferMinutes: number;
  minNoticeMinutes: number;
  horizonDays: number;
}

export interface Busy {
  startsAt: Date;
  /** Minutes the booking itself lasts; the buffer is added on top. */
  durationMinutes: number;
}

export interface Block {
  startsAt: Date;
  endsAt: Date;
}

export interface Slot {
  startsAt: string; // ISO instant
  localDate: string; // YYYY-MM-DD in the business time zone
  localTime: string; // HH:MM
  remaining: number;
}

export const LIMITS = {
  slotMinutes: [5, 480],
  capacity: [1, 100],
  bufferMinutes: [0, 240],
  minNoticeMinutes: [0, 10080],
  horizonDays: [1, 365],
  holdMinutes: [1, 60],
} as const;

export function defaultWeekly(): WeeklyDay[] {
  return Array.from({ length: 7 }, (_, day) => ({
    open: day >= 1 && day <= 6,
    ranges: [{ start: "10:00", end: day === 6 ? "14:00" : "19:00" }],
  }));
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (mins: number) => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;

/** Seven valid days; ranges must be HH:MM, end after start, not overlapping, at most 4 a day. */
export function normalizeWeekly(raw: unknown): WeeklyDay[] {
  const fallback = defaultWeekly();
  if (!Array.isArray(raw) || raw.length !== 7) return fallback;
  return raw.map((entry, i) => {
    if (!entry || typeof entry !== "object") return fallback[i];
    const e = entry as { open?: unknown; ranges?: unknown };
    const ranges = (Array.isArray(e.ranges) ? e.ranges : [])
      .flatMap((r) => {
        const { start, end } = (r ?? {}) as { start?: unknown; end?: unknown };
        return typeof start === "string" && typeof end === "string" && HHMM.test(start) && HHMM.test(end) && minutes(start) < minutes(end)
          ? [{ start, end }] : [];
      })
      .sort((a, b) => minutes(a.start) - minutes(b.start))
      .filter((r, idx, all) => idx === 0 || minutes(r.start) >= minutes(all[idx - 1].end))
      .slice(0, 4);
    return { open: e.open === true && ranges.length > 0, ranges };
  });
}

/** Offset (minutes) of a time zone from UTC at a given instant. */
function tzOffsetMinutes(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** The instant of a local date and time in a time zone (handles DST by re-checking the offset). */
export function zonedToUtc(localDate: string, localTime: string, timezone: string): Date {
  const [y, mo, d] = localDate.split("-").map(Number);
  const [h, mi] = localTime.split(":").map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  let guess = new Date(naive - tzOffsetMinutes(timezone, new Date(naive)) * 60_000);
  guess = new Date(naive - tzOffsetMinutes(timezone, guess) * 60_000);
  return guess;
}

export function localDateOf(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Free slots for a service between `fromDate` and `fromDate + days - 1`
 * (business-local dates), limited by the booking horizon and minimum notice.
 * Each slot reports how many more customers fit.
 */
export function listSlots(input: {
  settings: AvailabilitySettings;
  serviceMinutes: number;
  now: Date;
  fromDate?: string;
  days: number;
  busy: Busy[];
  blocks: Block[];
}): Slot[] {
  const { settings, now } = input;
  const tz = settings.timezone;
  const duration = Math.max(1, input.serviceMinutes || settings.slotMinutes);
  const buffer = settings.bufferMinutes * 60_000;
  const today = localDateOf(now, tz);
  const lastDate = addDays(today, settings.horizonDays - 1);
  const earliest = now.getTime() + settings.minNoticeMinutes * 60_000;
  const start = input.fromDate && input.fromDate > today ? input.fromDate : today;
  const busy = input.busy.map((b) => [b.startsAt.getTime(), b.startsAt.getTime() + b.durationMinutes * 60_000 + buffer] as const);
  const blocks = input.blocks.map((b) => [b.startsAt.getTime(), b.endsAt.getTime()] as const);
  const slots: Slot[] = [];

  for (let i = 0; i < Math.min(input.days, 62); i++) {
    const date = addDays(start, i);
    if (date > lastDate) break;
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const day = settings.weekly[weekday];
    if (!day?.open) continue;
    for (const range of day.ranges) {
      const rangeEnd = minutes(range.end);
      for (let t = minutes(range.start); t + duration <= rangeEnd; t += settings.slotMinutes) {
        const localTime = hhmm(t);
        const at = zonedToUtc(date, localTime, tz).getTime();
        if (at < earliest) continue;
        const end = at + duration * 60_000;
        if (blocks.some(([bs, be]) => overlaps(at, end, bs, be))) continue;
        const taken = busy.filter(([bs, be]) => overlaps(at, end + buffer, bs, be)).length;
        const remaining = settings.capacity - taken;
        if (remaining <= 0) continue;
        slots.push({ startsAt: new Date(at).toISOString(), localDate: date, localTime, remaining });
      }
    }
  }
  return slots;
}

/** Is this exact start time one of the offered slots with room left? */
export function isSlotOpen(input: Parameters<typeof listSlots>[0] & { startsAt: Date }): boolean {
  const date = localDateOf(input.startsAt, input.settings.timezone);
  return listSlots({ ...input, fromDate: date, days: 1 })
    .some((slot) => slot.startsAt === input.startsAt.toISOString());
}

// ---------------------------------------------------------------------------
// Per-staff calendars (ADR-091)
// ---------------------------------------------------------------------------

/** One bookable person: their own week (already resolved), capacity and services. */
export interface StaffCalendar {
  userId: string;
  weekly: WeeklyDay[];
  capacity: number;
  /** Services this person does; empty = every service. */
  serviceIds: readonly string[];
}

export interface StaffBusy extends Busy {
  /** null = not assigned to anyone (counts against nobody). */
  staffUserId: string | null;
}

export interface StaffBlock extends Block {
  /** null = the whole business is closed. */
  staffUserId: string | null;
}

export interface StaffSlot extends Slot {
  /** People free at this time, in the staff order. */
  staffUserIds: string[];
}

/** Pure: does this person take bookings for the service? */
export function staffDoesService(staff: Pick<StaffCalendar, "serviceIds">, serviceId: string | null | undefined): boolean {
  return staff.serviceIds.length === 0 || !serviceId || staff.serviceIds.includes(serviceId);
}

/**
 * Free slots when people have their own calendars: each person's slots are
 * worked out from their own week, bookings, holds and time off (plus the
 * business's blocked time), then merged by start time. `remaining` is the
 * total room across the people free at that time.
 */
export function listStaffSlots(input: Omit<Parameters<typeof listSlots>[0], "busy" | "blocks"> & {
  staff: readonly StaffCalendar[];
  serviceId?: string | null;
  busy: readonly StaffBusy[];
  blocks: readonly StaffBlock[];
  /** Only this person's slots. */
  onlyUserId?: string | null;
}): StaffSlot[] {
  const merged = new Map<string, StaffSlot>();
  for (const person of input.staff) {
    if (input.onlyUserId && person.userId !== input.onlyUserId) continue;
    if (!staffDoesService(person, input.serviceId)) continue;
    const slots = listSlots({
      settings: { ...input.settings, weekly: person.weekly, capacity: person.capacity },
      serviceMinutes: input.serviceMinutes,
      now: input.now,
      fromDate: input.fromDate,
      days: input.days,
      busy: input.busy.filter((b) => b.staffUserId === person.userId),
      blocks: input.blocks.filter((b) => b.staffUserId === null || b.staffUserId === person.userId),
    });
    for (const slot of slots) {
      const existing = merged.get(slot.startsAt);
      if (existing) {
        existing.remaining += slot.remaining;
        existing.staffUserIds.push(person.userId);
      } else {
        merged.set(slot.startsAt, { ...slot, staffUserIds: [person.userId] });
      }
    }
  }
  return [...merged.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/**
 * Pure: who gets an "any free person" booking — the free person with the
 * fewest bookings that day, then the staff order. Spreads work fairly.
 */
export function pickStaff(freeUserIds: readonly string[], bookingsThatDay: ReadonlyMap<string, number>): string | null {
  let best: string | null = null;
  let bestCount = Number.POSITIVE_INFINITY;
  for (const userId of freeUserIds) {
    const count = bookingsThatDay.get(userId) ?? 0;
    if (count < bestCount) {
      best = userId;
      bestCount = count;
    }
  }
  return best;
}
