import { describe, expect, it } from "vitest";
import { shareOfSent } from "./campaignRates";

describe("shareOfSent", () => {
  it("shows no rate before anything is sent", () => {
    expect(shareOfSent(0, 0)).toBeNull();
    expect(shareOfSent(5, -1)).toBeNull();
  });

  it("rounds to whole percents", () => {
    expect(shareOfSent(95, 100)).toBe("95%");
    expect(shareOfSent(2, 3)).toBe("67%");
    expect(shareOfSent(0, 40)).toBe("0%");
  });

  it("never rounds a partial result up to 100% or down to 0%", () => {
    expect(shareOfSent(999, 1000)).toBe("99%");
    expect(shareOfSent(1, 1000)).toBe("<1%");
    expect(shareOfSent(10, 10)).toBe("100%");
  });

  it("caps counts that run ahead of sends", () => {
    expect(shareOfSent(12, 10)).toBe("100%");
  });
});
