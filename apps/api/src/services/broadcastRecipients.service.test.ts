import { describe, expect, it } from "vitest";
import { normalizeRecipientNumbers, parseNumbersBlob } from "./broadcastRecipients.service";

describe("normalizeRecipientNumbers", () => {
  it("cleans, keeps a leading +, and dedupes by digits", () => {
    const out = normalizeRecipientNumbers([
      "+91 98123-45678",
      "(919) 812 345 678", // same digits as above → deduped
      "15551234567",
      "",
      "  ",
    ]);
    expect(out).toEqual(["+919812345678", "15551234567"]);
  });

  it("drops tokens outside E.164 length and non-numeric headers", () => {
    expect(normalizeRecipientNumbers(["phone", "123", "12345678901234567890"])).toEqual([]);
  });

  it("keeps duplicates when allowDuplicates is set, and honors max", () => {
    expect(normalizeRecipientNumbers(["15551234567", "15551234567"], { allowDuplicates: true })).toEqual([
      "15551234567",
      "15551234567",
    ]);
    expect(normalizeRecipientNumbers(["15551110000", "15552220000"], { max: 1 })).toEqual(["15551110000"]);
  });

  it("returns [] for non-array input", () => {
    expect(normalizeRecipientNumbers(null)).toEqual([]);
    expect(normalizeRecipientNumbers("15551234567")).toEqual([]);
  });
});

describe("parseNumbersBlob", () => {
  it("splits on newlines / commas / semicolons and trims", () => {
    expect(parseNumbersBlob("15551234567,15559998888\n+919812345678; 123")).toEqual([
      "15551234567",
      "15559998888",
      "+919812345678",
      "123",
    ]);
  });
});
