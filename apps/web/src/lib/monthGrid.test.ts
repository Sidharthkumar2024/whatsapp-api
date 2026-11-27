import { describe, expect, it } from "vitest";
import { inMonth, monthGrid, monthStart, shiftMonth } from "./monthGrid";

describe("monthGrid", () => {
  it("starts on the Monday on or before the 1st", () => {
    // 1 Nov 2026 is a Sunday.
    const grid = monthGrid("2026-11-15");
    expect(grid.start).toBe("2026-10-26");
    expect(grid.days[6]).toBe("2026-11-01");
    expect(grid.days).toHaveLength(42);
    expect(grid.days.at(-1)).toBe("2026-12-06");
  });

  it("uses only the weeks the month needs", () => {
    // Feb 2027 starts on a Monday and has 28 days: exactly four weeks.
    expect(monthGrid("2027-02-01").days).toHaveLength(28);
    // Dec 2026 starts on a Tuesday: five weeks.
    expect(monthGrid("2026-12-01").days).toHaveLength(35);
  });

  it("handles leap years", () => {
    expect(monthGrid("2028-02-10").days).toContain("2028-02-29");
  });
});

describe("month helpers", () => {
  it("moves across year ends", () => {
    expect(shiftMonth("2026-12-20", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-01-31", -1)).toBe("2025-12-01");
  });

  it("finds the month start and membership", () => {
    expect(monthStart("2026-11-27")).toBe("2026-11-01");
    expect(inMonth("2026-11-30", "2026-11-01")).toBe(true);
    expect(inMonth("2026-12-01", "2026-11-01")).toBe(false);
  });
});
