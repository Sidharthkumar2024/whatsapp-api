import { describe, expect, it } from "vitest";
import {
  type CouponForQuote,
  computeCouponQuote,
  effectiveCouponStatus,
  normalizeCouponCode,
} from "./partnerCoupon.service";

const now = new Date("2026-08-22T10:00:00.000Z");

function coupon(overrides: Partial<CouponForQuote> = {}): CouponForQuote {
  return {
    id: "coupon_1",
    code: "WELCOME20",
    status: "ACTIVE",
    discountType: "PERCENTAGE",
    discountValue: 20,
    currency: "INR",
    minimumAmount: 0,
    maxDiscountAmount: null,
    maxRedemptions: null,
    redeemedCount: 0,
    startsAt: null,
    expiresAt: null,
    ...overrides,
  };
}

describe("normalizeCouponCode", () => {
  it("normalizes valid partner codes", () => {
    expect(normalizeCouponCode(" welcome-20 ")).toBe("WELCOME-20");
  });

  it("rejects short or unsafe codes", () => {
    expect(() => normalizeCouponCode("x")).toThrow(/3-32/);
    expect(() => normalizeCouponCode("SAVE 20")).toThrow(/letters, numbers/);
  });
});

describe("effectiveCouponStatus", () => {
  it("resolves scheduled, expired, exhausted, and disabled states", () => {
    expect(
      effectiveCouponStatus(coupon({ startsAt: new Date("2026-08-23") }), now),
    ).toBe("SCHEDULED");
    expect(
      effectiveCouponStatus(
        coupon({ expiresAt: new Date("2026-08-22T09:00:00Z") }),
        now,
      ),
    ).toBe("EXPIRED");
    expect(
      effectiveCouponStatus(
        coupon({ maxRedemptions: 2, redeemedCount: 2 }),
        now,
      ),
    ).toBe("EXHAUSTED");
    expect(effectiveCouponStatus(coupon({ status: "DISABLED" }), now)).toBe(
      "DISABLED",
    );
  });
});

describe("computeCouponQuote", () => {
  it("calculates a percentage discount in integer minor units", () => {
    expect(computeCouponQuote(coupon(), 12_345, "INR", now)).toEqual({
      couponId: "coupon_1",
      code: "WELCOME20",
      currency: "INR",
      originalAmount: 12_345,
      discountAmount: 2_469,
      finalAmount: 9_876,
    });
  });

  it("caps percentage discounts", () => {
    expect(
      computeCouponQuote(coupon({ maxDiscountAmount: 500 }), 10_000, "INR", now)
        .discountAmount,
    ).toBe(500);
  });

  it("caps fixed discounts at the order amount", () => {
    const quote = computeCouponQuote(
      coupon({ discountType: "FIXED_AMOUNT", discountValue: 5_000 }),
      2_000,
      "INR",
      now,
    );
    expect(quote.discountAmount).toBe(2_000);
    expect(quote.finalAmount).toBe(0);
  });

  it("rejects currency mismatch, minimum failure, and inactive coupons", () => {
    expect(() => computeCouponQuote(coupon(), 1_000, "USD", now)).toThrow(
      /currency/i,
    );
    expect(() =>
      computeCouponQuote(coupon({ minimumAmount: 2_000 }), 1_000, "INR", now),
    ).toThrow(/minimum/i);
    expect(() =>
      computeCouponQuote(coupon({ status: "DISABLED" }), 1_000, "INR", now),
    ).toThrow(/disabled/i);
  });
});
