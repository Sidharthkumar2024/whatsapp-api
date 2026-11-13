import { describe, expect, it } from "vitest";
import { calculatorCountries, cleanCount, estimateMonthlyCost, rateFor, type PublicRateCountry } from "./metaCostCalculator";

const card: PublicRateCountry[] = [
  {
    countryCode: "IN",
    rates: {
      MARKETING: { currency: "INR", perMessageMicros: "870000", taxBps: 1800, gatewayFeeBps: 0 },
      UTILITY: { currency: "INR", perMessageMicros: "115000", taxBps: 1800, gatewayFeeBps: 0 },
      SERVICE: { currency: "INR", perMessageMicros: "0", taxBps: 1800, gatewayFeeBps: 0 },
    },
  },
  { countryCode: "DEFAULT", rates: { AUTHENTICATION: { currency: "INR", perMessageMicros: "2300000", taxBps: 0, gatewayFeeBps: 200 } } },
];

describe("WhatsApp cost calculator (ADR-089)", () => {
  it("uses the country's rate, else the DEFAULT rate, like the billing engine", () => {
    expect(rateFor(card, "IN", "MARKETING")?.perMessageMicros).toBe("870000");
    expect(rateFor(card, "IN", "AUTHENTICATION")?.perMessageMicros).toBe("2300000");
    expect(rateFor(card, "US", "MARKETING")).toBeNull();
  });

  it("adds tax and gateway fee on the subtotal, rounded up", () => {
    const est = estimateMonthlyCost(card, "IN", { MARKETING: 1000, UTILITY: 3, AUTHENTICATION: 10, SERVICE: 500 });
    const marketing = est.lines.find((l) => l.category === "MARKETING")!;
    expect(marketing).toMatchObject({ messages: 1000, perMessage: 0.87, charges: 870, tax: 156.6, fee: 0, total: 1026.6 });
    // 3 × ₹0.115 = ₹0.345; 18% = ₹0.0621 exactly.
    expect(est.lines.find((l) => l.category === "UTILITY")).toMatchObject({ charges: 0.345, tax: 0.0621 });
    expect(est.lines.find((l) => l.category === "AUTHENTICATION")).toMatchObject({ charges: 23, fee: 0.46, total: 23.46 });
    expect(est.lines.find((l) => l.category === "SERVICE")).toMatchObject({ charges: 0, total: 0 });
    expect(est.totals).toEqual([{ currency: "INR", charges: 893.345, tax: 156.6621, fee: 0.46, total: 1050.4671 }]);
    expect(est.missing).toEqual([]);
  });

  it("lists categories without a rate and ignores blank or bad counts", () => {
    const est = estimateMonthlyCost(card, "US", { MARKETING: 5, UTILITY: -2, SERVICE: Number.NaN });
    expect(est.missing).toEqual(["MARKETING"]);
    expect(est.lines).toEqual([]);
    expect(cleanCount("12.9")).toBe(12);
    expect(cleanCount("1e12")).toBe(100_000_000);
    expect(cleanCount("")).toBe(0);
  });

  it("offers countries by name with the fallback last", () => {
    const names: Record<string, string> = { IN: "India", AE: "United Arab Emirates" };
    const list = calculatorCountries([{ countryCode: "IN", rates: {} }, { countryCode: "AE", rates: {} }, card[1]], (c) => names[c] ?? c);
    expect(list).toEqual([{ code: "IN", name: "India" }, { code: "AE", name: "United Arab Emirates" }, { code: "DEFAULT", name: "Other countries" }]);
  });
});
