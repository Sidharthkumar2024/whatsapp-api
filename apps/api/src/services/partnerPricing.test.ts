import { describe, expect, it } from "vitest";
import { levelOf, normalizeDiscounts, quoteUpgrade, quoteYear, volumeDiscount } from "./partnerPricing";

const paidWhiteLabel = {
  basicPricePaise: 150_000, fullPricePaise: 250_000, freeAccounts: 10,
  volumeDiscounts: [{ minPaidCustomers: 100, percent: 20 }, { minPaidCustomers: 50, percent: 10 }],
};

describe("partner pricing", () => {
  it("treats plans without a level as FULL", () => {
    expect(levelOf({ partnerLevel: "BASIC" })).toBe("BASIC");
    expect(levelOf({ partnerLevel: null })).toBe("FULL");
    expect(levelOf({})).toBe("FULL");
  });

  it("uses free accounts for basic customers only", () => {
    expect(quoteYear(paidWhiteLabel, "BASIC", { paidCustomers: 0, freeUsed: 9 })).toMatchObject({ free: true, chargedPaise: 0 });
    expect(quoteYear(paidWhiteLabel, "BASIC", { paidCustomers: 0, freeUsed: 10 })).toMatchObject({ free: false, chargedPaise: 150_000 });
    expect(quoteYear(paidWhiteLabel, "FULL", { paidCustomers: 0, freeUsed: 0 })).toMatchObject({ free: false, chargedPaise: 250_000 });
  });

  it("applies the highest volume discount reached", () => {
    expect(volumeDiscount(paidWhiteLabel.volumeDiscounts, 49)).toBe(0);
    expect(volumeDiscount(paidWhiteLabel.volumeDiscounts, 50)).toBe(10);
    expect(volumeDiscount(paidWhiteLabel.volumeDiscounts, 150)).toBe(20);
    expect(quoteYear(paidWhiteLabel, "FULL", { paidCustomers: 100, freeUsed: 10 })).toMatchObject({ discountPercent: 20, chargedPaise: 200_000 });
    expect(normalizeDiscounts([{ minPaidCustomers: 0, percent: 10 }, { minPaidCustomers: 5, percent: 100 }, "x"])).toEqual([]);
  });

  it("keeps included FULL capacity separate from included BASIC capacity", () => {
    const tier = { ...paidWhiteLabel, includedFullAccounts: 2 };
    expect(quoteYear(tier, "FULL", { paidCustomers: 0, freeUsed: 10, freeFullUsed: 1 })).toMatchObject({ free: true, chargedPaise: 0 });
    expect(quoteYear(tier, "FULL", { paidCustomers: 0, freeUsed: 0, freeFullUsed: 2 })).toMatchObject({ free: false, chargedPaise: 250_000 });
    expect(quoteYear(tier, "BASIC", { paidCustomers: 0, freeUsed: 9, freeFullUsed: 2 })).toMatchObject({ free: true, chargedPaise: 0 });
  });

  it("charges only the prorated difference for an upgrade and nothing for a downgrade", () => {
    expect(quoteUpgrade(paidWhiteLabel, "BASIC", "FULL", { paidCustomers: 0, daysLeft: 365 }).chargedPaise).toBe(100_000);
    expect(quoteUpgrade(paidWhiteLabel, "BASIC", "FULL", { paidCustomers: 0, daysLeft: 73 }).chargedPaise).toBe(20_000);
    expect(quoteUpgrade(paidWhiteLabel, "BASIC", "FULL", { paidCustomers: 60, daysLeft: 365 }).chargedPaise).toBe(90_000);
    expect(quoteUpgrade(paidWhiteLabel, "FULL", "BASIC", { paidCustomers: 0, daysLeft: 365 }).chargedPaise).toBe(0);
    expect(quoteUpgrade(paidWhiteLabel, "BASIC", "FULL", { paidCustomers: 0, daysLeft: -5 }).chargedPaise).toBe(0);
  });

  it("charges a larger plan its own price and never covers it with an included account", () => {
    const tier = { ...paidWhiteLabel, includedFullAccounts: 2 };
    expect(quoteYear(tier, "FULL", { paidCustomers: 0, freeUsed: 0, freeFullUsed: 0, planPricePaise: 600_000 })).toMatchObject({ free: false, chargedPaise: 600_000 });
    expect(quoteYear(tier, "FULL", { paidCustomers: 100, freeUsed: 0, planPricePaise: 600_000 }).chargedPaise).toBe(480_000);
    expect(quoteYear(tier, "FULL", { paidCustomers: 0, freeUsed: 0, planPricePaise: 100 }).chargedPaise).toBe(250_000);
  });

  it("charges the difference when moving to a larger plan at the same level", () => {
    const year = { paidCustomers: 0, daysLeft: 365 };
    expect(quoteUpgrade(paidWhiteLabel, "FULL", "FULL", { ...year, toPlanPricePaise: 600_000 }).chargedPaise).toBe(350_000);
    expect(quoteUpgrade(paidWhiteLabel, "BASIC", "FULL", { ...year, toPlanPricePaise: 600_000 }).chargedPaise).toBe(450_000);
    expect(quoteUpgrade(paidWhiteLabel, "FULL", "FULL", { ...year, fromPlanPricePaise: 600_000, toPlanPricePaise: 1_600_000 }).chargedPaise).toBe(1_000_000);
    expect(quoteUpgrade(paidWhiteLabel, "FULL", "FULL", { ...year, fromPlanPricePaise: 600_000 }).chargedPaise).toBe(0);
  });
});
