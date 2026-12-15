import { afterEach, describe, expect, it } from "vitest";
import { whatsAppHistoryDateBounds, whatsAppHistoryDuration, whatsAppHistoryQuery, whatsAppHistoryStatus } from "../../../../packages/shared/src/whatsappCallingHistory";

const timezone = process.env.TZ;
afterEach(() => { if (timezone === undefined) delete process.env.TZ; else process.env.TZ = timezone; });
describe("WhatsApp history calendar and truthful call labels", () => {
  it("includes the entire selected last date and excludes the next local midnight", () => {
    process.env.TZ = "Asia/Kolkata";
    expect(whatsAppHistoryDateBounds("2026-12-15", "2026-12-15")).toEqual({ from: "2026-12-14T18:30:00.000Z", to: "2026-12-15T18:30:00.000Z" });
  });
  it("uses calendar arithmetic across23-hour and25-hour daylight-saving dates", () => {
    process.env.TZ = "America/New_York";
    for (const [date, hours] of [["2026-03-08", 23], ["2026-11-01", 25]] as const) {
      const bounds = whatsAppHistoryDateBounds(date, date);
      expect(Date.parse(bounds.to!) - Date.parse(bounds.from!)).toBe(hours * 3600_000);
    }
  });
  it("rejects impossible, malformed or reversed dates before a request is made", () => {
    expect(() => whatsAppHistoryDateBounds("2026-02-30", "")).toThrow("valid calendar");
    expect(() => whatsAppHistoryDateBounds("2026-2-03", "")).toThrow("YYYY-MM-DD");
    expect(() => whatsAppHistoryDateBounds("2026-12-16", "2026-12-15")).toThrow("end date");
    expect(() => whatsAppHistoryDateBounds("2024-02-29", "2024-02-29")).not.toThrow();
    expect(whatsAppHistoryDateBounds("", "")).toEqual({});
  });
  it("sends filtered dates and pagination to the server rather than filtering recent calls", () => {
    process.env.TZ = "UTC";
    const query = new URLSearchParams(whatsAppHistoryQuery({ numberId: "selected-number", status: "MISSED", from: "2026-12-01", to: "2026-12-15" }, 3, 15));
    expect(Object.fromEntries(query)).toEqual({ numberId: "selected-number", status: "MISSED", from: "2026-12-01T00:00:00.000Z", to: "2026-12-16T00:00:00.000Z", page: "3", pageSize: "15" });
  });
  it("does not turn an uncertain hangup or failed connected call into a successful completed call", () => {
    expect(whatsAppHistoryStatus({ status: "FAILED", connectedAt: "2026-12-15T00:00:00Z", endReason: "termination_unconfirmed" })).toBe("End unconfirmed");
    expect(whatsAppHistoryStatus({ status: "FAILED", connectedAt: "2026-12-15T00:00:00Z", endReason: "provider_failed" })).toBe("Failed");
    expect(whatsAppHistoryStatus({ status: "ENDED", connectedAt: "2026-12-15T00:00:00Z", endReason: "provider_terminated" })).toBe("Answered");
  });
  it("keeps missing duration distinct from a provider-recorded zero-second call", () => {
    expect(whatsAppHistoryDuration(null)).toBe("—"); expect(whatsAppHistoryDuration(0)).toBe("0:00");
    expect(whatsAppHistoryDuration(3661)).toBe("1:01:01"); expect(whatsAppHistoryDuration(-1)).toBe("—");
  });
});
