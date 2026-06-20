import { describe, expect, it } from "vitest";
import { computeSlaSummary } from "./reportsSla.service";

describe("computeSlaSummary", () => {
  it("is 100% when there is nothing to miss", () => {
    expect(computeSlaSummary(0, 0)).toEqual({ total: 0, misses: 0, hitRatePct: 100 });
  });
  it("computes a rounded hit rate", () => {
    expect(computeSlaSummary(10, 1)).toEqual({ total: 10, misses: 1, hitRatePct: 90 });
    expect(computeSlaSummary(3, 1)).toEqual({ total: 3, misses: 1, hitRatePct: 67 });
  });
  it("clamps misses to total and floors inputs", () => {
    expect(computeSlaSummary(5, 9)).toEqual({ total: 5, misses: 5, hitRatePct: 0 });
    expect(computeSlaSummary(4.9, 2.9)).toEqual({ total: 4, misses: 2, hitRatePct: 50 });
  });
});
