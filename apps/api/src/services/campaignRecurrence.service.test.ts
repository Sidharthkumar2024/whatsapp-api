import { describe, expect, it } from "vitest";
import {
  campaignRecurrenceSchema,
  encodeCampaignRecurrence,
  exposeCampaignRecurrences,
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

  it("accepts only bounded daily or weekly series", () => {
    expect(campaignRecurrenceSchema.safeParse(config).success).toBe(true);
    expect(campaignRecurrenceSchema.safeParse({ ...config, frequency: "MONTHLY" }).success).toBe(false);
    expect(campaignRecurrenceSchema.safeParse({ ...config, totalRuns: 1 }).success).toBe(false);
    expect(campaignRecurrenceSchema.safeParse({ ...config, totalRuns: 13 }).success).toBe(false);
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
