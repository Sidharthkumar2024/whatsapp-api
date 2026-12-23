import { afterEach, describe, expect, it, vi } from "vitest";
import { telegramHistoryQuery, telegramLocalDay, telegramLocalTime, telegramSchedule, telegramStatus } from "./telegram";

afterEach(() => vi.useRealTimers());
describe("Telegram local schedule and history boundaries", () => {
  it("converts inclusive local dates to exclusive UTC instants", () => {
    const query = new URLSearchParams(telegramHistoryQuery("2026-12-04", "2026-12-05"));
    expect(query.get("from")).toBe(new Date("2026-12-04T00:00").toISOString());
    expect(query.get("to")).toBe(new Date("2026-12-06T00:00").toISOString());
  });
  it.each([["2026-02-30", "2026-03-01"], ["invalid", "2026-12-04"], ["2026-12-05", "2026-12-04"], ["2026-01-01", "2026-12-04"]])("rejects invalid or unbounded history %s through %s", (from, to) => {
    expect(() => telegramHistoryQuery(from, to)).toThrow();
  });
  it("round-trips local time and rejects past or distant scheduling", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-04T00:00:00Z"));
    const value = new Date(Date.now() + 2 * 86400000); value.setSeconds(0, 0);
    const local = telegramLocalTime(value.toISOString());
    expect(telegramSchedule(local)).toBe(value.toISOString());
    expect(telegramLocalDay(value)).toBe(local.slice(0, 10));
    for (const invalid of ["", "2026-02-30T12:00", "2026-01-01T12:00", "2028-12-04T12:00"]) expect(() => telegramSchedule(invalid)).toThrow();
  });
  it("does not label queued or uncertain messages as accepted or read", () => {
    expect(telegramStatus("SCHEDULED")).toBe("Queued");
    expect(telegramStatus("SENT")).toBe("Accepted by Telegram");
    expect(telegramStatus("UNKNOWN")).toBe("Outcome uncertain");
  });
});
