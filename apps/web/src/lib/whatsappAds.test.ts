import { afterEach, describe, expect, it, vi } from "vitest";
import { adPhoneTest, adResultsQuery, type WhatsAppAdNumber } from "./whatsappAds";

afterEach(() => vi.unstubAllEnvs());
const number: WhatsAppAdNumber = { id: "number-a", phoneNumberId: "987654321098765", label: "Sales", displayPhoneNumber: "+1 415 555 0123", isPrimary: true, status: "ACTIVE", available: true, reason: null, senderRevision: "a".repeat(64), testPhoneNumber: "14155550123" };

describe("WhatsApp ad handoff helpers", () => {
  it("uses the visible telephone rather than the provider ID and encodes the message", () => {
    expect(adPhoneTest(number, "Hello & welcome?" )).toBe("https://wa.me/14155550123?text=Hello%20%26%20welcome%3F");
    expect(adPhoneTest({ ...number, testPhoneNumber: null }, "Hello")).toBeNull();
    expect(adPhoneTest({ ...number, available: false }, "Hello")).toBeNull();
    expect(adPhoneTest({ ...number, testPhoneNumber: "+1<script>" }, "Hello")).toBeNull();
    expect(adPhoneTest(number, "x".repeat(301))).toBeNull();
  });
  it.each([
    ["2026-03-08", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
    ["2026-11-01", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
  ])("uses local midnight boundaries across daylight-saving changes on%s", (date, start, end) => {
    vi.stubEnv("TZ", "America/New_York");
    const query = adResultsQuery({ from: date, to: date, groupBy: "DAY", wabaNumberId: "number-a" });
    expect(query).toMatchObject({ from: start, to: end, groupBy: "DAY", wabaNumberId: "number-a" });
  });
  it.each([
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "2026-12-05", to: "2026-12-01" },
    { from: "2025-01-01", to: "2026-12-01" },
    { from: "", to: "2026-12-01" },
  ])("rejects invalid or over-wide date selections%j", dates => {
    expect(() => adResultsQuery({ ...dates, groupBy: "AD", wabaNumberId: "" })).toThrow();
  });
});
