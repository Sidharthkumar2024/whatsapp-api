import { describe, expect, it } from "vitest";
import {
  availabilityLabel,
  formatMoney,
  isUniqueViolation,
  normalizeRetailerId,
  validateProductInput,
} from "./commerceCore";

describe("formatMoney", () => {
  it("formats minor units with symbol, grouping, 2 decimals", () => {
    expect(formatMoney(129900, "INR")).toBe("₹1,299.00");
    expect(formatMoney(500, "USD")).toBe("$5.00");
    expect(formatMoney(1234567, "EUR")).toBe("€12,345.67");
  });
  it("falls back to the code for unknown currencies", () => {
    expect(formatMoney(1000, "JPY")).toBe("JPY 10.00");
  });
});

describe("normalizeRetailerId", () => {
  it("trims, hyphenates whitespace, uppercases", () => {
    expect(normalizeRetailerId("  sku 123 ")).toBe("SKU-123");
  });
  it("returns '' for non-strings", () => {
    expect(normalizeRetailerId(null)).toBe("");
  });
});

describe("validateProductInput", () => {
  it("accepts a valid product", () => {
    expect(
      validateProductInput({ title: "Tee", retailerId: "SKU1", price: 999, currency: "INR" }),
    ).toEqual([]);
  });
  it("flags missing title, sku, and bad price", () => {
    const e = validateProductInput({ title: "  ", retailerId: "", price: -5 });
    expect(e).toHaveLength(3);
  });
  it("rejects non-integer price and bad currency", () => {
    expect(validateProductInput({ title: "x", retailerId: "s", price: 9.5 }).join(" ")).toMatch(
      /whole number/,
    );
    expect(
      validateProductInput({ title: "x", retailerId: "s", price: 9, currency: "rupee" }).join(" "),
    ).toMatch(/3-letter/);
  });
});

describe("availabilityLabel", () => {
  it("maps known values", () => {
    expect(availabilityLabel("OUT_OF_STOCK")).toBe("Out of stock");
    expect(availabilityLabel("WEIRD")).toBe("WEIRD");
  });
});

describe("isUniqueViolation", () => {
  it("detects a Prisma P2002 error", () => {
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
  });
  it("ignores other errors", () => {
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation({ code: "P2025" })).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});
