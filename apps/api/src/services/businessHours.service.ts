import { prisma, type Prisma } from "@nexaflow/db";

// =====================================================================
// Business hours (Settings → Business Hours). One row per tenant. The schedule
// helpers and the timezone-aware isWithinBusinessHours check are pure and
// unit-tested; get/upsert are the only I/O.
// =====================================================================

export interface DaySchedule {
  open: boolean;
  start: string; // "HH:MM" 24h
  end: string; // "HH:MM" 24h
  /** Optional second shift on the same day, e.g. 17:00–21:00 after a lunch break. */
  split?: { start: string; end: string };
}

export interface Holiday {
  date: string; // YYYY-MM-DD in the business time zone
  name?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_HOLIDAYS = 100;

// Indexed by JS Date#getDay(): 0 = Sunday … 6 = Saturday.
export const DAY_LABELS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function defaultSchedule(): DaySchedule[] {
  return DAY_LABELS.map((_, day) => ({
    open: day >= 1 && day <= 5, // Mon–Fri
    start: "09:00",
    end: "17:00",
  }));
}

function coerceTime(v: unknown, fallback: string): string {
  return typeof v === "string" && HHMM.test(v) ? v : fallback;
}

/** Pure: always returns exactly 7 entries (Sun..Sat), filling gaps with defaults. */
export function normalizeSchedule(raw: unknown): DaySchedule[] {
  const def = defaultSchedule();
  if (!Array.isArray(raw)) return def;
  return def.map((d, i) => {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") return d;
    const e = entry as Record<string, unknown>;
    const day: DaySchedule = {
      open: typeof e.open === "boolean" ? e.open : d.open,
      start: coerceTime(e.start, d.start),
      end: coerceTime(e.end, d.end),
    };
    const split = e.split as Record<string, unknown> | undefined;
    if (split && typeof split === "object" && typeof split.start === "string" && typeof split.end === "string" &&
        HHMM.test(split.start) && HHMM.test(split.end) && split.start < split.end) {
      day.split = { start: split.start, end: split.end };
    }
    return day;
  });
}

function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export interface BusinessHoursConfig {
  timezone: string;
  enabled: boolean;
  schedule: DaySchedule[];
  holidays?: Holiday[];
}

/** Pure: valid, de-duplicated, sorted holidays (max 100). */
export function normalizeHolidays(raw: unknown): Holiday[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Map<string, Holiday>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { date, name } = item as Record<string, unknown>;
    if (typeof date !== "string" || !ISO_DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) continue;
    seen.set(date, { date, ...(typeof name === "string" && name.trim() ? { name: name.trim().slice(0, 60) } : {}) });
  }
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, MAX_HOLIDAYS);
}

/** YYYY-MM-DD of `now` in the given time zone. */
export function zonedDate(timezone: string, now: Date): string | null {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return null;
  }
}

export interface ZonedDayMinute {
  dayIndex: number;
  minutes: number;
}

/** Resolve an instant into a weekday + minute-of-day for an IANA timezone. */
export function getZonedDayMinute(
  timezone: string,
  now: Date,
): ZonedDayMinute | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const weekday = parts.find((part) => part.type === "weekday")?.value ?? "Sun";
    const rawHour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
    const dayIndex = SHORT_DAYS.indexOf(weekday);
    return {
      dayIndex: dayIndex < 0 ? 0 : dayIndex,
      minutes: hour * 60 + minute,
    };
  } catch {
    return null;
  }
}

/** Pure: is `now` within the configured open hours? Disabled ⇒ always true. */
export function isWithinBusinessHours(config: BusinessHoursConfig, now: Date): boolean {
  if (!config.enabled) return true;
  const schedule =
    config.schedule.length === 7 ? config.schedule : normalizeSchedule(config.schedule);
  const zoned = getZonedDayMinute(config.timezone, now);
  if (!zoned) return true; // unknown timezone → don't enforce
  const today = zonedDate(config.timezone, now);
  if (today && config.holidays?.some((holiday) => holiday.date === today)) return false;
  const previous = schedule[(zoned.dayIndex + 6) % 7];
  if (previous?.open) {
    const previousStart = minutesOfDay(previous.start);
    const previousEnd = minutesOfDay(previous.end);
    if (previousEnd < previousStart && zoned.minutes < previousEnd) return true;
  }
  const day = schedule[zoned.dayIndex];
  if (!day || !day.open) return false;
  const start = minutesOfDay(day.start);
  const end = minutesOfDay(day.end);
  if (zoned.minutes >= start && (end < start || zoned.minutes < end)) return true;
  if (day.split) {
    return zoned.minutes >= minutesOfDay(day.split.start) && zoned.minutes < minutesOfDay(day.split.end);
  }
  return false;
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function getBusinessHours(tenantId: string): Promise<BusinessHoursConfig> {
  const row = await prisma.businessHours.findUnique({ where: { tenantId } });
  if (!row) {
    return { timezone: "UTC", enabled: false, schedule: defaultSchedule(), holidays: [] };
  }
  return {
    timezone: row.timezone,
    enabled: row.enabled,
    schedule: normalizeSchedule(row.schedule),
    holidays: normalizeHolidays(row.holidays),
  };
}

export interface UpsertInput {
  timezone?: string;
  enabled?: boolean;
  schedule?: unknown;
  holidays?: unknown;
}

export async function upsertBusinessHours(
  tenantId: string,
  input: UpsertInput,
): Promise<BusinessHoursConfig> {
  const requested = (input.timezone ?? "UTC").trim() || "UTC";
  const timezone = isValidTimezone(requested) ? requested : "UTC";
  const enabled = input.enabled ?? false;
  const schedule = normalizeSchedule(input.schedule);
  // Holidays are optional in the request; leave saved ones untouched when omitted.
  const holidays = input.holidays === undefined ? undefined : normalizeHolidays(input.holidays);
  const holidayData = holidays === undefined ? {} : { holidays: holidays as unknown as Prisma.InputJsonValue };
  const row = await prisma.businessHours.upsert({
    where: { tenantId },
    update: { timezone, enabled, schedule: schedule as unknown as Prisma.InputJsonValue, ...holidayData },
    create: { tenantId, timezone, enabled, schedule: schedule as unknown as Prisma.InputJsonValue, ...holidayData },
  });
  return {
    timezone: row.timezone,
    enabled: row.enabled,
    schedule: normalizeSchedule(row.schedule),
    holidays: normalizeHolidays(row.holidays),
  };
}
