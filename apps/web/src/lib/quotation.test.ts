import { describe, expect, it } from "vitest";
import { paise, quotationTotals, toPaise } from "./quotation";

describe("quotation money", () => {
  it("reads typed amounts and refuses anything else", () => {
    expect([toPaise("1,499.50"), toPaise("₹ 20"), toPaise("")]).toEqual([149950, 2000, 0]);
    expect([toPaise("12.345"), toPaise("-5"), toPaise("abc")]).toEqual([null, null, null]);
  });
  it("taxes each line after its share of the discount", () => {
    const items = [{ name: "A", quantity: 2, unitPaise: 50000, taxPercent: 18 }, { name: "B", quantity: 1, unitPaise: 100000, taxPercent: 0 }];
    expect(quotationTotals(items, 20000)).toEqual({ subtotalPaise: 200000, taxPaise: 16200, totalPaise: 196200 });
  });
  it("shows rupees the Indian way", () => expect(paise(12345678)).toBe("₹1,23,456.78"));
});
