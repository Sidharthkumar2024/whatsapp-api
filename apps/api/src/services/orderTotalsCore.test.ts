import { describe, expect, it } from "vitest";
import { computeOrderTotals, lineTotal } from "./orderTotalsCore";

describe("lineTotal", () => {
  it("multiplies price by quantity", () => {
    expect(lineTotal(1299, 3)).toBe(3897);
  });
  it("floors quantity and clamps negatives to 0", () => {
    expect(lineTotal(1000, 2.9)).toBe(2000);
    expect(lineTotal(1000, -1)).toBe(0);
    expect(lineTotal(-50, 2)).toBe(0);
  });
});

describe("computeOrderTotals", () => {
  it("sums lines with no tax/discount", () => {
    expect(
      computeOrderTotals([
        { unitPrice: 1000, quantity: 2 },
        { unitPrice: 500, quantity: 1 },
      ]),
    ).toEqual({ subtotal: 2500, tax: 0, discount: 0, total: 2500 });
  });

  it("applies tax on the post-discount subtotal", () => {
    // subtotal 2000, discount 500 → taxable 1500, tax 18% = 270, total 1770
    expect(
      computeOrderTotals([{ unitPrice: 2000, quantity: 1 }], { taxRate: 0.18, discount: 500 }),
    ).toEqual({ subtotal: 2000, tax: 270, discount: 500, total: 1770 });
  });

  it("caps discount at the subtotal and never goes negative", () => {
    const t = computeOrderTotals([{ unitPrice: 1000, quantity: 1 }], { discount: 5000 });
    expect(t).toEqual({ subtotal: 1000, tax: 0, discount: 1000, total: 0 });
  });

  it("handles an empty order", () => {
    expect(computeOrderTotals([])).toEqual({ subtotal: 0, tax: 0, discount: 0, total: 0 });
  });
});
