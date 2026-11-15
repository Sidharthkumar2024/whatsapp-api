import { describe, expect, it } from "vitest";
import {
  campaignRecurrenceSchema,
  encodeCampaignRecurrence,
  exposeCampaignRecurrences,
  nextForeverRunDate,
  readCampaignRecurrence,
  recurringCampaignDates,
} from "./campaignRecurrence.service";

const seriesId = "a".repeat(24);
const config = { frequency: "DAILY" as const, totalRuns: 3, timeZone: "America/New_York" };

function dates(first: string, overrides: Partial<Parameters<typeof recurringCampaignDates>[1]> = {}) {
  return recurringCampaignDates(new Date(first), { ...config, ...overrides }).map((instant) => instant.toISOString());
}

describe("finite recurring broadcast schedules", () => {
  it("keeps the local daily send hour after daylight saving starts", () => {
    expect(dates("2027-03-13T14:00:00.123Z")).toEqual([
      "2027-03-13T14:00:00.123Z",
      "2027-03-14T13:00:00.123Z",
      "2027-03-15T13:00:00.123Z",
    ]);
  });

  it("uses the earlier instant when a weekly send's local time repeats", () => {
    expect(dates("2027-10-31T05:30:00.000Z", { frequency: "WEEKLY" })).toEqual([
      "2027-10-31T05:30:00.000Z",
      "2027-11-07T05:30:00.000Z",
      "2027-11-14T06:30:00.000Z",
    ]);
  });

  it("rejects a nonexistent local send time and invalid time zones", () => {
    expect(() => dates("2027-03-13T07:30:00.000Z")).toThrow("skipped local time");
    expect(() => dates("2027-03-13T07:30:00.000Z", { timeZone: "Invalid/Zone" })).toThrow("valid IANA");
  });

  it("keeps the supplied first instant and supports fractional UTC offsets", () => {
    expect(dates("2027-03-13T03:31:00.000Z", { timeZone: "Asia/Kathmandu" })).toEqual([
      "2027-03-13T03:31:00.000Z",
      "2027-03-14T03:31:00.000Z",
      "2027-03-15T03:31:00.000Z",
    ]);
  });

  it("accepts bounded daily, weekly, monthly or yearly series", () => {
    expect(campaignRecurrenceSchema.safeParse(config).success).toBe(true);
    expect(campaignRecurrenceSchema.safeParse({ ...config, frequency: "MONTHLY" }).success).toBe(true);
    expect(campaignRecurrenceSchema.safeParse({ ...config, frequency: "YEARLY", until: "2030-01-31" }).success).toBe(true);
    expect(campaignRecurrenceSchema.safeParse({ ...config, frequency: "HOURLY" }).success).toBe(false);
    expect(campaignRecurrenceSchema.safeParse({ ...config, totalRuns: 1 }).success).toBe(false);
    expect(campaignRecurrenceSchema.safeParse({ ...config, totalRuns: 25 }).success).toBe(false);
    expect(campaignRecurrenceSchema.safeParse({ ...config, until: "31/01/2030" }).success).toBe(false);
  });

  it("keeps the day of the month for monthly runs, clamping short months, and stops at the end date", () => {
    const first = new Date("2027-01-31T04:30:00.000Z"); // 10:00 in Kolkata
    const monthly = recurringCampaignDates(first, { frequency: "MONTHLY", totalRuns: 4, timeZone: "Asia/Kolkata" });
    expect(monthly.map((d) => d.toISOString())).toEqual([
      "2027-01-31T04:30:00.000Z", "2027-02-28T04:30:00.000Z", "2027-03-31T04:30:00.000Z", "2027-04-30T04:30:00.000Z",
    ]);
    const capped = recurringCampaignDates(first, { frequency: "MONTHLY", totalRuns: 24, timeZone: "Asia/Kolkata", until: "2027-03-31" });
    expect(capped).toHaveLength(3);
    const yearly = recurringCampaignDates(new Date("2028-02-29T04:30:00.000Z"), { frequency: "YEARLY", totalRuns: 2, timeZone: "Asia/Kolkata" });
    expect(yearly[1].toISOString()).toBe("2029-02-28T04:30:00.000Z");
  });

  it("spaces runs by the chosen calendar interval and preserves older schedules", () => {
    const first = "2027-03-07T14:00:00.000Z";
    expect(dates(first, { frequency: "WEEKLY", interval: 2 })).toEqual([
      first, "2027-03-21T13:00:00.000Z", "2027-04-04T13:00:00.000Z",
    ]);
    expect(campaignRecurrenceSchema.safeParse({ ...config, interval: 13 }).success).toBe(false);
    expect(campaignRecurrenceSchema.parse({ ...config, interval: 1 }).interval).toBeUndefined();
    expect(readCampaignRecurrence(encodeCampaignRecurrence({
      ...config, interval: 2, seriesId, runNumber: 1, stoppedAt: null, skippedAt: null,
    }))?.interval).toBe(2);
    expect(nextForeverRunDate({
      frequency: "MONTHLY", interval: 2, forever: true, timeZone: "UTC",
      seriesId, runNumber: 2, stoppedAt: null, skippedAt: null, firstAt: "2027-01-31T10:00:00.000Z",
    })?.toISOString()).toBe("2027-05-31T10:00:00.000Z");
  });

  it("preserves ordinary campaigns and attributes the stop marker to every run of its own series", () => {
    const stoppedAt = "2027-03-13T00:00:00.000Z";
    const first = { ...config, seriesId, runNumber: 1, stoppedAt: null, skippedAt: null };
    const second = { ...first, runNumber: 2, stoppedAt };
    const third = { ...first, seriesId: "b".repeat(24) };
    const campaigns = exposeCampaignRecurrences([
      { id: "first", runEvery: encodeCampaignRecurrence(first) },
      { id: "second", runEvery: encodeCampaignRecurrence(second) },
      { id: "another-series", runEvery: encodeCampaignRecurrence(third) },
      { id: "legacy", runEvery: "0 8 * * 1" },
    ]);
    expect(campaigns.map(({ id, recurrence }) => [id, recurrence?.stoppedAt])).toEqual([
      ["first", stoppedAt], ["second", stoppedAt], ["another-series", null], ["legacy", undefined],
    ]);
    expect(readCampaignRecurrence(encodeCampaignRecurrence(first).replace(seriesId, "c".repeat(24)))).toBeNull();
  });
});

describe("repeat until stopped (ADR-086)", () => {
  const forever = { frequency: "WEEKLY" as const, timeZone: "UTC", forever: true };

  it("accepts forever without totalRuns but still needs one of them", () => {
    expect(campaignRecurrenceSchema.safeParse(forever).success).toBe(true);
    expect(campaignRecurrenceSchema.safeParse({ frequency: "WEEKLY", timeZone: "UTC" }).success).toBe(false);
  });

  it("works out the next weekly date from the first send", () => {
    const next = nextForeverRunDate({ ...forever, seriesId, runNumber: 3, stoppedAt: null, skippedAt: null, firstAt: "2027-01-04T09:00:00.000Z" });
    expect(next?.toISOString()).toBe("2027-01-25T09:00:00.000Z");
  });

  it("keeps a forever series running through a missing spring clock time", () => {
    const series = { ...forever, ...config, forever: true, seriesId, stoppedAt: null, skippedAt: null, firstAt: "2027-03-13T07:30:00.000Z" };
    expect(nextForeverRunDate({ ...series, runNumber: 1 })?.toISOString()).toBe("2027-03-14T07:30:00.000Z");
    expect(nextForeverRunDate({ ...series, runNumber: 2 })?.toISOString()).toBe("2027-03-15T06:30:00.000Z");
  });

  it("ends a forever series after its until date and ignores finite series", () => {
    expect(nextForeverRunDate({ ...forever, until: "2027-01-10", seriesId, runNumber: 2, stoppedAt: null, skippedAt: null, firstAt: "2027-01-04T09:00:00.000Z" })).toBeNull();
    expect(nextForeverRunDate({ frequency: "WEEKLY", totalRuns: 3, timeZone: "UTC", seriesId, runNumber: 1, stoppedAt: null, skippedAt: null })).toBeNull();
  });

  it("keeps runs past 12 in their series", () => {
    const stored = encodeCampaignRecurrence({ frequency: "DAILY", totalRuns: 24, timeZone: "UTC", seriesId, runNumber: 13, stoppedAt: null, skippedAt: null });
    expect(readCampaignRecurrence(stored)?.runNumber).toBe(13);
  });
});
