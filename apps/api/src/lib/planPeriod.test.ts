import { describe, expect, it } from "vitest";
import { planPeriodEnd } from "./planPeriod";

const end = (start: string, cycle: string) => planPeriodEnd(new Date(start), cycle).toISOString().slice(0, 10);

describe("planPeriodEnd", () => {
  it("gives each cycle its full length", () => {
    expect(end("2026-12-24T10:00:00Z", "MONTHLY")).toBe("2027-01-24");
    expect(end("2026-12-24T10:00:00Z", "quarterly")).toBe("2027-03-24");
    expect(end("2026-12-24T10:00:00Z", "yearly")).toBe("2027-12-24");
    expect(end("2026-12-24T10:00:00Z", "ANNUAL")).toBe("2027-12-24");
  });

  it("stays inside the target month", () => {
    expect(end("2027-01-31T10:00:00Z", "monthly")).toBe("2027-02-28");
    expect(end("2028-02-29T10:00:00Z", "annual")).toBe("2029-02-28");
  });
});
