import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { businessHours: { findUnique: mocks.findUnique, upsert: mocks.upsert } },
}));

import {
  defaultSchedule,
  getBusinessHours,
  isWithinBusinessHours,
  normalizeHolidays,
  normalizeSchedule,
  upsertBusinessHours,
} from "./businessHours.service";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("defaultSchedule", () => {
  it("opens Mon–Fri and closes the weekend", () => {
    const s = defaultSchedule();
    expect(s).toHaveLength(7);
    expect(s[0].open).toBe(false); // Sunday
    expect(s[1].open).toBe(true); // Monday
    expect(s[6].open).toBe(false); // Saturday
    expect(s[1]).toMatchObject({ start: "09:00", end: "17:00" });
  });
});

describe("normalizeSchedule", () => {
  it("returns the default for non-arrays", () => {
    expect(normalizeSchedule("nope")).toHaveLength(7);
    expect(normalizeSchedule(null)[1].open).toBe(true);
  });
  it("fills gaps and rejects malformed times", () => {
    const s = normalizeSchedule([{ open: false, start: "bad", end: "25:99" }]);
    expect(s).toHaveLength(7);
    expect(s[0]).toEqual({ open: false, start: "09:00", end: "17:00" });
    // remaining days fall back to defaults
    expect(s[1].open).toBe(true);
  });
});

describe("isWithinBusinessHours", () => {
  const cfg = (over: Partial<{ enabled: boolean; timezone: string }> = {}) => ({
    enabled: true,
    timezone: "UTC",
    schedule: defaultSchedule(),
    ...over,
  });

  it("is always open when disabled", () => {
    expect(isWithinBusinessHours(cfg({ enabled: false }), new Date("2026-06-21T10:00:00Z"))).toBe(true);
  });

  it("UTC: inside Mon 09–17, outside before/after, closed on Sunday", () => {
    expect(isWithinBusinessHours(cfg(), new Date("2026-06-22T10:00:00Z"))).toBe(true);
    expect(isWithinBusinessHours(cfg(), new Date("2026-06-22T18:00:00Z"))).toBe(false);
    expect(isWithinBusinessHours(cfg(), new Date("2026-06-21T10:00:00Z"))).toBe(false);
  });

  it("respects the timezone (same instant differs UTC vs IST)", () => {
    const instant = new Date("2026-06-22T05:00:00Z"); // Mon 05:00 UTC = Mon 10:30 IST
    expect(isWithinBusinessHours(cfg({ timezone: "UTC" }), instant)).toBe(false);
    expect(isWithinBusinessHours(cfg({ timezone: "Asia/Kolkata" }), instant)).toBe(true);
  });

  it("keeps an overnight shift open into the next local day until its end", () => {
    const config = cfg({ timezone: "Asia/Kolkata" });
    config.schedule[6] = { open: true, start: "22:00", end: "02:00" };
    expect(isWithinBusinessHours(config, new Date("2026-06-20T17:00:00Z"))).toBe(true);
    expect(isWithinBusinessHours(config, new Date("2026-06-20T20:00:00Z"))).toBe(true);
    expect(isWithinBusinessHours(config, new Date("2026-06-20T20:30:00Z"))).toBe(false);
  });

  it("does not enforce when the timezone is invalid", () => {
    expect(isWithinBusinessHours(cfg({ timezone: "Mars/Phobos" }), new Date("2026-06-21T10:00:00Z"))).toBe(
      true,
    );
  });
});

describe("getBusinessHours / upsertBusinessHours", () => {
  it("returns disabled defaults when no row exists", async () => {
    mocks.findUnique.mockResolvedValue(null);
    const c = await getBusinessHours("t1");
    expect(c).toMatchObject({ timezone: "UTC", enabled: false });
    expect(c.schedule).toHaveLength(7);
  });

  it("falls back to UTC for an invalid timezone on upsert", async () => {
    mocks.upsert.mockImplementation((args: { create: Record<string, unknown> }) => ({
      timezone: args.create.timezone,
      enabled: args.create.enabled,
      schedule: args.create.schedule,
    }));
    const c = await upsertBusinessHours("t1", { timezone: "Not/AZone", enabled: true, schedule: [] });
    expect(c.timezone).toBe("UTC");
    expect(c.enabled).toBe(true);
    expect(c.schedule).toHaveLength(7);
  });
});

describe("split shifts and holidays", () => {
  const base = defaultSchedule();
  // 2026-11-16 is a Monday.
  const at = (hhmm: string, date = "2026-11-16") => new Date(`${date}T${hhmm}:00Z`);

  it("opens in the second shift and closes in the break", () => {
    const schedule = normalizeSchedule(base.map((d, i) => (i === 1
      ? { open: true, start: "09:00", end: "13:00", split: { start: "17:00", end: "21:00" } }
      : d)));
    const config = { timezone: "UTC", enabled: true, schedule };
    expect(isWithinBusinessHours(config, at("10:00"))).toBe(true);
    expect(isWithinBusinessHours(config, at("15:00"))).toBe(false);
    expect(isWithinBusinessHours(config, at("18:30"))).toBe(true);
    expect(isWithinBusinessHours(config, at("21:00"))).toBe(false);
  });

  it("drops invalid second shifts", () => {
    const schedule = normalizeSchedule(base.map((d, i) => (i === 1 ? { ...d, split: { start: "20:00", end: "18:00" } } : d)));
    expect(schedule[1].split).toBeUndefined();
  });

  it("is closed all day on a holiday in the business time zone", () => {
    const config = { timezone: "Asia/Kolkata", enabled: true, schedule: base, holidays: normalizeHolidays([{ date: "2026-11-16", name: "Holiday" }]) };
    // 05:00 UTC = 10:30 IST on Monday 16 Nov, normally open.
    expect(isWithinBusinessHours(config, at("05:00"))).toBe(false);
    expect(isWithinBusinessHours({ ...config, holidays: [] }, at("05:00"))).toBe(true);
  });

  it("normalizes holidays", () => {
    expect(normalizeHolidays([{ date: "2026-12-25" }, { date: "bad" }, { date: "2026-01-26", name: " Republic Day " }, { date: "2026-12-25", name: "dup" }]))
      .toEqual([{ date: "2026-01-26", name: "Republic Day" }, { date: "2026-12-25", name: "dup" }]);
    expect(normalizeHolidays("nope")).toEqual([]);
  });
});
