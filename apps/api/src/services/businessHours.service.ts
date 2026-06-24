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
}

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
    return {
      open: typeof e.open === "boolean" ? e.open : d.open,
      start: coerceTime(e.start, d.start),
      end: coerceTime(e.end, d.end),
    };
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
}

/** Pure: is `now` within the configured open hours? Disabled ⇒ always true. */
export function isWithinBusinessHours(config: BusinessHoursConfig, now: Date): boolean {
  if (!config.enabled) return true;
  const schedule =
    config.schedule.length === 7 ? config.schedule : normalizeSchedule(config.schedule);
  let dayIndex: number;
  let minutes: number;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: config.timezone || "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
    const hourRaw = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const hour = hourRaw === 24 ? 0 : hourRaw;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    dayIndex = SHORT_DAYS.indexOf(weekday);
    if (dayIndex < 0) dayIndex = 0;
    minutes = hour * 60 + minute;
  } catch {
    return true; // unknown timezone → don't enforce
  }
  const day = schedule[dayIndex];
  if (!day || !day.open) return false;
  return minutes >= minutesOfDay(day.start) && minutes < minutesOfDay(day.end);
}

function isValidTimezone(tz: string): boolean {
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
    return { timezone: "UTC", enabled: false, schedule: defaultSchedule() };
  }
  return {
    timezone: row.timezone,
    enabled: row.enabled,
    schedule: normalizeSchedule(row.schedule),
  };
}

export interface UpsertInput {
  timezone?: string;
  enabled?: boolean;
  schedule?: unknown;
}

export async function upsertBusinessHours(
  tenantId: string,
  input: UpsertInput,
): Promise<BusinessHoursConfig> {
  const requested = (input.timezone ?? "UTC").trim() || "UTC";
  const timezone = isValidTimezone(requested) ? requested : "UTC";
  const enabled = input.enabled ?? false;
  const schedule = normalizeSchedule(input.schedule);
  const row = await prisma.businessHours.upsert({
    where: { tenantId },
    update: { timezone, enabled, schedule: schedule as unknown as Prisma.InputJsonValue },
    create: { tenantId, timezone, enabled, schedule: schedule as unknown as Prisma.InputJsonValue },
  });
  return {
    timezone: row.timezone,
    enabled: row.enabled,
    schedule: normalizeSchedule(row.schedule),
  };
}
