import { describe, expect, it } from "vitest";
import { clampLimit, toSafeLoginActivity } from "./loginActivity.service";

describe("toSafeLoginActivity", () => {
  it("maps fields and ISO-formats the timestamp", () => {
    const safe = toSafeLoginActivity({
      id: "a1",
      action: "LOGIN",
      ipAddress: "203.0.113.5",
      userAgent: "Mozilla/5.0",
      createdAt: new Date("2026-06-20T10:00:00.000Z"),
    });
    expect(safe).toEqual({
      id: "a1",
      action: "LOGIN",
      ipAddress: "203.0.113.5",
      userAgent: "Mozilla/5.0",
      at: "2026-06-20T10:00:00.000Z",
    });
  });

  it("passes through null ip/userAgent", () => {
    const safe = toSafeLoginActivity({
      id: "a2",
      action: "LOGIN_FAILED",
      ipAddress: null,
      userAgent: null,
      createdAt: new Date(0),
    });
    expect(safe.ipAddress).toBeNull();
    expect(safe.userAgent).toBeNull();
    expect(safe.at).toBe("1970-01-01T00:00:00.000Z");
  });
});

describe("clampLimit", () => {
  it("defaults when missing/zero/NaN", () => {
    expect(clampLimit(undefined)).toBe(20);
    expect(clampLimit(0)).toBe(20);
    expect(clampLimit(Number.NaN)).toBe(20);
  });
  it("clamps to [1, 50] and floors", () => {
    expect(clampLimit(5)).toBe(5);
    expect(clampLimit(5.9)).toBe(5);
    expect(clampLimit(999)).toBe(50);
    expect(clampLimit(-3)).toBe(1);
  });
});
