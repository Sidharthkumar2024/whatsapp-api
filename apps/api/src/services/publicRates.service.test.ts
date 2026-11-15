import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {}, WhatsAppProviderKey: { META: "META" } }));

import { buildPublicRateCard } from "./publicRates.service";

const row = (over: Record<string, unknown>) => ({
  countryCode: "IN", category: "MARKETING", currency: "INR", baseCostMicros: 780_000n, providerCostMicros: 0n,
  taxBps: 1800, gatewayFeeBps: 0, effectiveFrom: new Date("2026-01-01"), ...over,
}) as Parameters<typeof buildPublicRateCard>[0][number];

describe("public rate card (ADR-089)", () => {
  it("keeps the newest row per country and category and adds the provider fee", () => {
    const card = buildPublicRateCard([
      row({}),
      row({ baseCostMicros: 860_000n, providerCostMicros: 10_000n, effectiveFrom: new Date("2026-07-01") }),
      row({ category: "UTILITY", baseCostMicros: 115_000n }),
    ]);
    expect(card).toEqual([{
      countryCode: "IN",
      rates: {
        MARKETING: { currency: "INR", perMessageMicros: "870000", taxBps: 1800, gatewayFeeBps: 0 },
        UTILITY: { currency: "INR", perMessageMicros: "115000", taxBps: 1800, gatewayFeeBps: 0 },
      },
    }]);
  });

  it("sorts countries and puts the fallback row last", () => {
    const card = buildPublicRateCard([row({ countryCode: "DEFAULT" }), row({ countryCode: "US", currency: "USD" }), row({ countryCode: "AE" })]);
    expect(card.map((c) => c.countryCode)).toEqual(["AE", "US", "DEFAULT"]);
  });

  it("is empty when no rates are published", () => {
    expect(buildPublicRateCard([])).toEqual([]);
  });
});
