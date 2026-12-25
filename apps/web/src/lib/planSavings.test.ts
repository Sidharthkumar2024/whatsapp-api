import { describe, expect, it } from "vitest";
import { periodSaving } from "./planSavings";

const plan = (name: string, billingCycle: string, priceInPaisa: number) => ({ name, billingCycle, priceInPaisa });

describe("plan savings", () => {
  const plans = [plan("STARTER", "monthly", 0), plan("SOLO", "monthly", 49_900), plan("SOLO", "quarterly", 134_900), plan("SOLO", "annual", 399_900),
    plan("PRO", "monthly", 199_900), plan("PRO", "annual", 1_599_900)];
  it("shows the smallest saving across plans", () => {
    expect(periodSaving(plans, "quarterly")).toBe(10);
    expect(periodSaving(plans, "annual")).toBe(33);
  });
  it("claims nothing without a monthly price or a real saving", () => {
    expect(periodSaving([plan("SOLO", "annual", 499_900)], "annual")).toBe(0);
    expect(periodSaving([plan("SOLO", "monthly", 100), plan("SOLO", "yearly", 1_300)], "annual")).toBe(0);
  });
});
