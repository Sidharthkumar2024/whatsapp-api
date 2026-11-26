import { describe, expect, it } from "vitest";
import {
  defaultWeekly, isSlotOpen, listSlots, listStaffSlots, normalizeWeekly, pickStaff, staffDoesService, zonedToUtc, type AvailabilitySettings,
} from "./bookingSlots";

const weekly = normalizeWeekly(Array.from({ length: 7 }, (_, d) => ({
  open: d === 1, // Monday only
  ranges: [{ start: "09:00", end: "11:00" }, { start: "17:00", end: "18:00" }],
})));
const settings: AvailabilitySettings = {
  timezone: "Asia/Kolkata", weekly, slotMinutes: 30, capacity: 1, bufferMinutes: 0, minNoticeMinutes: 0, horizonDays: 30,
};
// Sunday 15 Nov 2026, 12:00 IST.
const now = new Date("2026-11-15T06:30:00Z");
const monday = "2026-11-16";

describe("time zones", () => {
  it("converts local business time to UTC, including DST zones", () => {
    expect(zonedToUtc("2026-11-16", "09:00", "Asia/Kolkata").toISOString()).toBe("2026-11-16T03:30:00.000Z");
    expect(zonedToUtc("2026-07-01", "09:00", "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "09:00", "America/New_York").toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });
});

describe("normalizeWeekly", () => {
  it("keeps valid, sorted, non-overlapping ranges and falls back otherwise", () => {
    const days = normalizeWeekly(Array.from({ length: 7 }, () => ({
      open: true, ranges: [{ start: "14:00", end: "16:00" }, { start: "09:00", end: "15:00" }, { start: "18:00", end: "17:00" }],
    })));
    expect(days[0].ranges).toEqual([{ start: "09:00", end: "15:00" }]);
    expect(normalizeWeekly("nope")).toEqual(defaultWeekly());
    expect(normalizeWeekly(Array(7).fill({ open: true, ranges: [] }))[0].open).toBe(false);
  });
});

describe("listSlots", () => {
  it("offers slots inside each range that fit the service", () => {
    const slots = listSlots({ settings, serviceMinutes: 60, now, days: 3, busy: [], blocks: [] });
    expect(slots.map((s) => `${s.localDate} ${s.localTime}`)).toEqual([
      `${monday} 09:00`, `${monday} 09:30`, `${monday} 10:00`, `${monday} 17:00`,
    ]);
    expect(slots[0].startsAt).toBe("2026-11-16T03:30:00.000Z");
  });

  it("respects capacity and the buffer after each booking", () => {
    const booked = [{ startsAt: zonedToUtc(monday, "09:00", settings.timezone), durationMinutes: 30 }];
    const one = listSlots({ settings, serviceMinutes: 30, now, days: 2, busy: booked, blocks: [] }).map((s) => s.localTime);
    expect(one).not.toContain("09:00");
    expect(one).toContain("09:30");
    const withBuffer = listSlots({ settings: { ...settings, bufferMinutes: 15 }, serviceMinutes: 30, now, days: 2, busy: booked, blocks: [] }).map((s) => s.localTime);
    expect(withBuffer).not.toContain("09:30");
    const twoAtOnce = listSlots({ settings: { ...settings, capacity: 2 }, serviceMinutes: 30, now, days: 2, busy: booked, blocks: [] });
    expect(twoAtOnce.find((s) => s.localTime === "09:00")?.remaining).toBe(1);
  });

  it("applies minimum notice, horizon and blocked time", () => {
    const soon = new Date("2026-11-16T03:00:00Z"); // 08:30 IST Monday
    const notice = listSlots({ settings: { ...settings, minNoticeMinutes: 90 }, serviceMinutes: 30, now: soon, days: 1, busy: [], blocks: [] });
    expect(notice[0].localTime).toBe("10:00");
    expect(listSlots({ settings: { ...settings, horizonDays: 1 }, serviceMinutes: 30, now, days: 5, busy: [], blocks: [] })).toEqual([]);
    const blocked = listSlots({
      settings, serviceMinutes: 30, now, days: 2, busy: [],
      blocks: [{ startsAt: zonedToUtc(monday, "09:15", settings.timezone), endsAt: zonedToUtc(monday, "10:00", settings.timezone) }],
    }).map((s) => s.localTime);
    expect(blocked).toEqual(["10:00", "10:30", "17:00", "17:30"]);
  });

  it("checks one exact time for booking", () => {
    const base = { settings, serviceMinutes: 30, now, days: 1, busy: [], blocks: [] };
    expect(isSlotOpen({ ...base, startsAt: zonedToUtc(monday, "09:30", settings.timezone) })).toBe(true);
    expect(isSlotOpen({ ...base, startsAt: zonedToUtc(monday, "09:40", settings.timezone) })).toBe(false);
    expect(isSlotOpen({ ...base, startsAt: zonedToUtc(monday, "12:00", settings.timezone) })).toBe(false);
  });
});

describe("per-staff slots (ADR-091)", () => {
  const nineToEleven = normalizeWeekly(Array.from({ length: 7 }, () => ({ open: true, ranges: [{ start: "09:00", end: "11:00" }] })));
  const tenToTwelve = normalizeWeekly(Array.from({ length: 7 }, () => ({ open: true, ranges: [{ start: "10:00", end: "12:00" }] })));
  const staff = [
    { userId: "ua", weekly: nineToEleven, capacity: 1, serviceIds: [] },
    { userId: "ub", weekly: tenToTwelve, capacity: 2, serviceIds: ["s2"] },
  ];
  const base = { settings, serviceMinutes: 30, now, fromDate: monday, days: 1, staff };
  const at = (time: string) => zonedToUtc(monday, time, "Asia/Kolkata");
  const view = (slots: ReturnType<typeof listStaffSlots>) => slots.map((s) => `${s.localTime} ${s.remaining} ${s.staffUserIds.join("+")}`);

  it("merges each person's own week and adds up the room", () => {
    expect(view(listStaffSlots({ ...base, serviceId: "s2", busy: [], blocks: [] }))).toEqual([
      "09:00 1 ua", "09:30 1 ua", "10:00 3 ua+ub", "10:30 3 ua+ub", "11:00 2 ub", "11:30 2 ub",
    ]);
  });

  it("filters by service and by person", () => {
    expect(view(listStaffSlots({ ...base, serviceId: "s1", busy: [], blocks: [] }))).toEqual(["09:00 1 ua", "09:30 1 ua", "10:00 1 ua", "10:30 1 ua"]);
    expect(view(listStaffSlots({ ...base, serviceId: "s2", onlyUserId: "ub", busy: [], blocks: [] }))).toEqual(["10:00 2 ub", "10:30 2 ub", "11:00 2 ub", "11:30 2 ub"]);
    expect(staffDoesService({ serviceIds: [] }, "s9")).toBe(true);
    expect(staffDoesService({ serviceIds: ["s2"] }, null)).toBe(true);
  });

  it("counts bookings against their person only, and time off for one person or everyone", () => {
    const busy = [
      { startsAt: at("10:00"), durationMinutes: 30, staffUserId: "ua" },
      { startsAt: at("10:00"), durationMinutes: 30, staffUserId: null },
    ];
    const blocks = [
      { startsAt: at("11:00"), endsAt: at("11:30"), staffUserId: "ub" },
      { startsAt: at("09:00"), endsAt: at("09:30"), staffUserId: null },
    ];
    expect(view(listStaffSlots({ ...base, serviceId: "s2", busy, blocks }))).toEqual([
      "09:30 1 ua", "10:00 2 ub", "10:30 3 ua+ub", "11:30 2 ub",
    ]);
  });

  it("picks the free person with the fewest bookings that day, then staff order", () => {
    expect(pickStaff(["ua", "ub"], new Map())).toBe("ua");
    expect(pickStaff(["ua", "ub"], new Map([["ua", 2], ["ub", 1]]))).toBe("ub");
    expect(pickStaff(["ua", "ub"], new Map([["ua", 1], ["ub", 1]]))).toBe("ua");
    expect(pickStaff([], new Map())).toBeNull();
  });
});
