import { describe, expect, it } from "vitest";
import {
  buildRechargeBreakdown,
  gatewayForRechargeMethod,
  rechargePresetsForGateway,
} from "./rechargeCheckout";

describe("recharge checkout", () => {
  it("routes India payment methods through Razorpay", () => {
    expect(gatewayForRechargeMethod("UPI")).toBe("RAZORPAY");
    expect(gatewayForRechargeMethod("NETBANKING")).toBe("RAZORPAY");
    expect(gatewayForRechargeMethod("CARD")).toBe("RAZORPAY");
    expect(gatewayForRechargeMethod("WALLET")).toBe("RAZORPAY");
  });

  it("routes international cards through Stripe", () => {
    expect(gatewayForRechargeMethod("INTERNATIONAL_CARD")).toBe("STRIPE");
  });

  it("uses sensible presets for each checkout currency", () => {
    expect(rechargePresetsForGateway("RAZORPAY")).toEqual([
      500, 1000, 2000, 5000,
    ]);
    expect(rechargePresetsForGateway("STRIPE")).toEqual([10, 25, 50, 100]);
  });

  it("does not invent platform fees or taxes", () => {
    expect(buildRechargeBreakdown(500)).toEqual({
      walletCredit: 500,
      discount: 0,
      platformFee: 0,
      payableNow: 500,
    });
    expect(buildRechargeBreakdown(Number.NaN)).toEqual({
      walletCredit: 0,
      discount: 0,
      platformFee: 0,
      payableNow: 0,
    });
  });

  it("keeps full wallet credit while reducing only the payable amount", () => {
    expect(buildRechargeBreakdown(1_000, 250)).toEqual({
      walletCredit: 1_000,
      discount: 250,
      platformFee: 0,
      payableNow: 750,
    });
    expect(buildRechargeBreakdown(500, 700)).toEqual({
      walletCredit: 500,
      discount: 500,
      platformFee: 0,
      payableNow: 0,
    });
  });
});
