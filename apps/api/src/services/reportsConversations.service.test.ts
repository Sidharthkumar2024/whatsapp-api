import { describe, expect, it } from "vitest";
import { roundAvgSeconds } from "./reportsConversations.service";

describe("roundAvgSeconds", () => {
  it("returns null for null/undefined/non-finite", () => {
    expect(roundAvgSeconds(null)).toBeNull();
    expect(roundAvgSeconds(undefined)).toBeNull();
    expect(roundAvgSeconds(Number.NaN)).toBeNull();
  });
  it("rounds to whole seconds", () => {
    expect(roundAvgSeconds(36)).toBe(36);
    expect(roundAvgSeconds(36.4)).toBe(36);
    expect(roundAvgSeconds(36.6)).toBe(37);
    expect(roundAvgSeconds(0)).toBe(0);
  });
});
