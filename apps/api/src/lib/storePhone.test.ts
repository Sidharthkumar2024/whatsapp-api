import { describe, expect, it } from "vitest";
import { isCashOnDelivery, storePhone } from "./storePhone";

describe("store phone numbers", () => {
  it.each([
    ["98123 45678", "IN", "+919812345678"], ["098123-45678", "IN", "+919812345678"], ["919812345678", "IN", "+919812345678"],
    ["+91 98123 45678", "US", "+919812345678"], ["0091 98123 45678", null, "+919812345678"], ["9198765432", "IN", "+919198765432"],
    ["(202) 555-0102", "us", "+12025550102"], ["050 123 4567", "AE", "+971501234567"], ["919888877777", undefined, "+919888877777"],
    ["09812345678", undefined, null], ["12", "IN", null], ["", "IN", null], [null, "IN", null], ["98123 45678", "XX", "+9812345678"],
  ])("reads %s from %s as %s", (raw, country, expected) => {
    expect(storePhone(raw, country)).toBe(expected);
  });
  it("knows cash on delivery from both stores", () => {
    expect(isCashOnDelivery("cod")).toBe(true);
    expect(isCashOnDelivery(["Cash on Delivery (COD)"])).toBe(true);
    expect(isCashOnDelivery("razorpay", ["codex pay"], null)).toBe(false);
  });
});
