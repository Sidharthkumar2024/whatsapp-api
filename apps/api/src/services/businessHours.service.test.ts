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
