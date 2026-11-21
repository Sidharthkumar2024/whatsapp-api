import { afterEach, describe, expect, it, vi } from "vitest";
import { addPlanMonths, availableCustomerPlanCheckouts } from "./customerPlanCheckout.service";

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
});
