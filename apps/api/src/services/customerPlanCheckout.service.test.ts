import { afterEach, describe, expect, it, vi } from "vitest";
import { addPlanMonths, availableCustomerPlanCheckouts } from "./customerPlanCheckout.service";
import { readUpgradeFunding, type UpgradeFunding } from "./customerPlanUpgrade.service";

const tenant = { type: "DIRECT", parentTenantId: null, status: "ACTIVE" };
const solo = { id: "solo", name: "SOLO", priceInPaisa: 399_900, billingCycle: "annual" };
const growth = { id: "growth", name: "GROWTH", priceInPaisa: 599_900, billingCycle: "annual" };
const plans = [solo, growth, { ...growth, id: "custom", name: "CUSTOM" }, { ...growth, id: "free", priceInPaisa: 0 }];
const now = new Date("2026-11-15T00:00:00Z");

function configure() {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_testfixture");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "testfixture");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "testfixture");
}

afterEach(() => vi.unstubAllEnvs());

describe("customer plan checkout pricing and terms", () => {
  it("requires a configured tax basis and prevents test-mode checkout in production", () => {
    configure();
    expect(availableCustomerPlanCheckouts(tenant, plans, null, null, now)).toEqual([]);
    vi.stubEnv("NODE_ENV", "production");
    expect(availableCustomerPlanCheckouts(tenant, plans, null, 0, now)).toEqual([]);
  });

  it("returns the server-priced total only for eligible direct plans and allows early same-plan renewal", () => {
    configure();
    expect(availableCustomerPlanCheckouts(tenant, plans, null, 1200, now)).toEqual([
      { planId: "solo", subtotalInPaisa: 399_900, taxInPaisa: 47_988, amountInPaisa: 447_888, currency: "INR", periodMonths: 12 },
      { planId: "growth", subtotalInPaisa: 599_900, taxInPaisa: 71_988, amountInPaisa: 671_888, currency: "INR", periodMonths: 12 },
    ]);
    const current = { planId: solo.id, plan: solo, currentPeriodEnd: new Date("2026-12-30T00:00:00Z") };
    expect(availableCustomerPlanCheckouts(tenant, plans, current, 1200, now).map(offer => offer.planId)).toEqual([solo.id]);
    expect(availableCustomerPlanCheckouts({ ...tenant, parentTenantId: "reseller" }, plans, null, 1200, now)).toEqual([]);
  });

  it("preserves the UTC clock and clamps billing periods at month boundaries", () => {
    expect(addPlanMonths(new Date("2026-01-31T17:25:00Z"), 1).toISOString()).toBe("2026-02-28T17:25:00.000Z");
    expect(addPlanMonths(new Date("2024-02-29T17:25:00Z"), 12).toISOString()).toBe("2025-02-28T17:25:00.000Z");
  });

  it("applies the unused prepaid days before tax for a higher plan in the same cycle", () => {
    const periodStart = "2026-11-01T00:00:00.000Z";
    const periodEnd = "2026-12-01T00:00:00.000Z";
    const current = { planId: solo.id, plan: { ...solo, billingCycle: "monthly" }, currentPeriodEnd: new Date(periodEnd) };
    const funding: UpgradeFunding = { checkoutId: "previous", subscriptionId: "current", planId: solo.id,
      subscriptionPeriodStart: periodStart, periodStart, periodEnd, fundedInPaisa: 1_000 };
    const monthlyGrowth = { ...growth, priceInPaisa: 2_000, billingCycle: "monthly" };
    const getOffers = (target: typeof growth, effective = new Date("2026-11-16T00:00:00Z")) =>
      availableCustomerPlanCheckouts(tenant, [target], current, 1800, effective, ["SWIFTUPI"], funding);
    expect(getOffers(monthlyGrowth)).toEqual([{
      planId: growth.id, planPriceInPaisa: 2_000, creditInPaisa: 500,
      subtotalInPaisa: 1_500, taxInPaisa: 270, amountInPaisa: 1_770, currency: "INR", periodMonths: 1,
    }]);
    expect(getOffers(monthlyGrowth, new Date("2026-11-16T00:00:01Z"))[0]?.creditInPaisa).toBe(467);
    expect(getOffers({ ...monthlyGrowth, priceInPaisa: 500 })).toEqual([]);
    expect(getOffers({ ...monthlyGrowth, priceInPaisa: 550 })).toEqual([]);
    expect(getOffers({ ...monthlyGrowth, billingCycle: "annual" })).toEqual([]);
    expect(getOffers({ ...monthlyGrowth, name: "SOLO" })).toEqual([]);
  });

  it("requires matching captured funding and rejects conflicting paid future coverage", async () => {
    const periodStart = new Date("2026-11-01T00:00:00Z");
    const periodEnd = new Date("2026-12-01T00:00:00Z");
    const subscription = { id: "sub", planId: solo.id, isTrial: false, currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd, plan: { ...solo, billingCycle: "monthly" } };
    const payment = { id: "paid", planId: solo.id, paidAt: periodStart, updatedAt: periodStart,
      paidPeriodStart: null, paidPeriodEnd: null, gatewayLinkId: "ORDER1", periodMonths: 1,
      subtotalInPaisa: 1_000, taxInPaisa: 180, amountInPaisa: 1_180, currency: "INR",
      creditInPaisa: 0, planPriceInPaisa: null };
    const findMany = vi.fn().mockResolvedValue([payment]);
    const db = { customerPlanCheckout: { findMany } } as unknown as Parameters<typeof readUpgradeFunding>[0];
    await expect(readUpgradeFunding(db, "workspace", subscription, now)).resolves.toMatchObject({ fundedInPaisa: 1_000 });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "workspace", subscriptionId: "sub", status: "PAID" }),
    }));
    const historical = await readUpgradeFunding(db, "workspace", {
      ...subscription, currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    }, now);
    expect(historical).toBeNull();
    findMany.mockResolvedValue([
      { ...payment, paidPeriodStart: periodStart, paidPeriodEnd: periodEnd },
      { ...payment, id: "renewal", paidPeriodStart: periodEnd, paidPeriodEnd: new Date("2027-01-01T00:00:00Z") },
    ]);
    await expect(readUpgradeFunding(db, "workspace", subscription, now)).resolves.toBeNull();
    findMany.mockResolvedValue([{ ...payment, paidPeriodStart: periodStart, paidPeriodEnd: periodEnd,
      creditInPaisa: 500, subtotalInPaisa: 500, planPriceInPaisa: 1_000, taxInPaisa: 90, amountInPaisa: 590 }]);
    await expect(readUpgradeFunding(db, "workspace", subscription, now)).resolves.toMatchObject({ fundedInPaisa: 1_000 });
  });
});
