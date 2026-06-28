import { describe, expect, it } from "vitest";
import {
  mapMetaAvailability,
  mapMetaProduct,
  mapMetaProducts,
  parseMetaPrice,
} from "./commerceCatalogSync";

describe("parseMetaPrice", () => {
  it("numeric amount with an explicit currency", () => {
    expect(parseMetaPrice(999, "INR")).toEqual({ price: 99900, currency: "INR" });
    expect(parseMetaPrice("12.50", "usd")).toEqual({ price: 1250, currency: "USD" });
  });
  it("trailing ISO code", () => {
    expect(parseMetaPrice("1234.50 USD")).toEqual({ price: 123450, currency: "USD" });
  });
  it("leading currency symbol", () => {
    expect(parseMetaPrice("$9.99")).toEqual({ price: 999, currency: "USD" });
    expect(parseMetaPrice("₹1,299.00")).toEqual({ price: 129900, currency: "INR" });
  });
  it("falls back cleanly on junk / missing", () => {
    expect(parseMetaPrice(undefined)).toEqual({ price: 0, currency: "INR" });
    expect(parseMetaPrice("free", "EUR")).toEqual({ price: 0, currency: "EUR" });
  });
});

describe("mapMetaAvailability", () => {
  it("maps Meta strings to the enum", () => {
    expect(mapMetaAvailability("in stock")).toBe("IN_STOCK");
    expect(mapMetaAvailability("out of stock")).toBe("OUT_OF_STOCK");
    expect(mapMetaAvailability("available for order")).toBe("PREORDER");
    expect(mapMetaAvailability(undefined)).toBe("IN_STOCK");
  });
});

describe("mapMetaProduct", () => {
  it("maps a full product", () => {
    expect(
      mapMetaProduct({
        retailer_id: "TEE-1",
        name: "Cotton Tee",
        description: "Soft",
        price: "499.00 INR",
        image_url: "https://x/y.jpg",
        availability: "in stock",
      }),
    ).toEqual({
      retailerId: "TEE-1",
      title: "Cotton Tee",
      description: "Soft",
      price: 49900,
      currency: "INR",
      imageUrl: "https://x/y.jpg",
      availability: "IN_STOCK",
    });
  });
  it("drops products with no retailer id, and titles fall back to the SKU", () => {
    expect(mapMetaProduct({ name: "no sku" })).toBeNull();
    expect(mapMetaProduct({ retailer_id: "S1" })?.title).toBe("S1");
  });
});

describe("mapMetaProducts", () => {
  it("maps a batch and drops the SKU-less", () => {
    const out = mapMetaProducts([{ retailer_id: "A", price: 100 }, { name: "skip" }]);
    expect(out).toHaveLength(1);
    expect(out[0].retailerId).toBe("A");
  });
});
