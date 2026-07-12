import { describe, expect, it } from "vitest";
import { classifyCircuit } from "./providerCircuit.service";

// Pure decision-core tests for the provider circuit breaker. No I/O — the
// cached DB-backed isCircuitOpen() is exercised through the factory test.

const opts = { minSamples: 10, failureThreshold: 0.5 };

describe("classifyCircuit", () => {
  it("stays closed below the minimum sample volume, even at 100% failure", () => {
    expect(classifyCircuit({ totalSamples: 9, failureRate: 1 }, opts)).toBe("closed");
  });

  it("stays closed with zero samples", () => {
    expect(classifyCircuit({ totalSamples: 0, failureRate: 0 }, opts)).toBe("closed");
  });

  it("opens at exactly the failure threshold once enough samples exist (inclusive)", () => {
    expect(classifyCircuit({ totalSamples: 10, failureRate: 0.5 }, opts)).toBe("open");
  });

  it("stays closed just under the failure threshold", () => {
    expect(classifyCircuit({ totalSamples: 100, failureRate: 0.49 }, opts)).toBe("closed");
  });

  it("opens well above the threshold with ample samples", () => {
    expect(classifyCircuit({ totalSamples: 200, failureRate: 0.9 }, opts)).toBe("open");
  });

  it("opens exactly at the minimum sample boundary (inclusive on min)", () => {
    // minSamples is inclusive: totalSamples === minSamples is enough signal.
    expect(classifyCircuit({ totalSamples: 10, failureRate: 0.8 }, opts)).toBe("open");
  });

  it("stays closed one sample under the minimum boundary (exclusive below)", () => {
    expect(classifyCircuit({ totalSamples: 9, failureRate: 0.8 }, opts)).toBe("closed");
  });

  it("stays closed on a perfectly healthy provider", () => {
    expect(classifyCircuit({ totalSamples: 500, failureRate: 0 }, opts)).toBe("closed");
  });

  it("fails safe (closed) on non-finite failureRate", () => {
    expect(classifyCircuit({ totalSamples: 50, failureRate: NaN }, opts)).toBe("closed");
  });

  it("fails safe (closed) on non-finite totalSamples", () => {
    expect(classifyCircuit({ totalSamples: NaN, failureRate: 1 }, opts)).toBe("closed");
  });

  it("honours a custom threshold", () => {
    expect(
      classifyCircuit(
        { totalSamples: 50, failureRate: 0.25 },
        { minSamples: 10, failureThreshold: 0.2 },
      ),
    ).toBe("open");
  });
});
