import { describe, expect, it } from "vitest";
import { formatDateTime } from "./appointment.service";

describe("appointment time in messages", () => {
  it("uses the business time zone, not the server's", () => {
    const at = new Date("2026-12-25T11:30:00Z");
    expect(formatDateTime(at, "Asia/Kolkata")).toMatch(/5:00/);
    expect(formatDateTime(at, "UTC")).toMatch(/11:30/);
  });
});
