import { describe, expect, it } from "vitest";
import { classifyProviderRouteHealth } from "./platformMonitor.service";

describe("classifyProviderRouteHealth", () => {
  it("below the minimum sample volume → no item, regardless of success rate", () => {
    expect(
      classifyProviderRouteHealth({ totalSends: 5, successRate: 0.1 }).severity,
    ).toBeNull();
  });

  it("healthy rate at sufficient volume → no item", () => {
    expect(
      classifyProviderRouteHealth({ totalSends: 50, successRate: 0.95 }).severity,
    ).toBeNull();
  });

  it("rate just under the HIGH threshold (80%) → HIGH", () => {
    expect(
      classifyProviderRouteHealth({ totalSends: 50, successRate: 0.79 }).severity,
    ).toBe("HIGH");
  });

  it("rate under the URGENT threshold (50%) → URGENT", () => {
    expect(
      classifyProviderRouteHealth({ totalSends: 50, successRate: 0.4 }).severity,
    ).toBe("URGENT");
  });

  it("exactly at the HIGH threshold → no item (boundary is exclusive)", () => {
    expect(
      classifyProviderRouteHealth({ totalSends: 50, successRate: 0.8 }).severity,
    ).toBeNull();
  });

  it("zero success rate at sufficient volume → URGENT", () => {
    expect(
      classifyProviderRouteHealth({ totalSends: 20, successRate: 0 }).severity,
    ).toBe("URGENT");
  });
});
