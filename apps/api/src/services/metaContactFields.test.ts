import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  extractContactFields,
  hashPhoneForMeta,
  normalizePhone,
  type MetaFieldDatum,
} from "./metaContactFields";

const f = (name: string, value: string): MetaFieldDatum => ({ name, values: [value] });

describe("extractContactFields", () => {
  it("maps default field names", () => {
    const out = extractContactFields([
      f("full_name", "Asha Rao"),
      f("phone_number", "+91 98765 43210"),
      f("email", "asha@example.com"),
    ]);
    expect(out).toMatchObject({
      name: "Asha Rao",
      phoneNumber: "+91 98765 43210",
      email: "asha@example.com",
    });
  });

  it("prefers first+last over a 'name'-substring false match (e.g. company_name)", () => {
    const out = extractContactFields([
      f("company_name", "Acme Corp"),
      f("first_name", "Asha"),
      f("last_name", "Rao"),
    ]);
    // The old code matched company_name via the bare "name" pattern; now
    // first+last wins.
    expect(out.name).toBe("Asha Rao");
  });

  it("falls back to a bare 'name' field when there's no full/first/last", () => {
    expect(extractContactFields([f("name", "Solo Name")]).name).toBe("Solo Name");
  });

  it("matches phone via mobile/whatsapp aliases and trims values", () => {
    expect(extractContactFields([f("Mobile Number", "  12345 ")]).phoneNumber).toBe("12345");
    expect(extractContactFields([f("whatsapp", "999")]).phoneNumber).toBe("999");
  });

  it("returns nulls when nothing matches", () => {
    expect(extractContactFields([f("favourite_colour", "blue")])).toMatchObject({
      name: null,
      phoneNumber: null,
      email: null,
    });
  });
});

describe("normalizePhone", () => {
  it("keeps a valid leading +", () => {
    expect(normalizePhone("+91 98765-43210")).toBe("+919876543210");
  });
  it("adds a + to a bare number", () => {
    expect(normalizePhone("9876543210")).toBe("+9876543210");
  });
  it("rejects too-short / invalid", () => {
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("abc")).toBeNull();
  });
});

describe("hashPhoneForMeta", () => {
  it("SHA-256s the digits (dropping the +)", () => {
    const expected = createHash("sha256").update("919876543210").digest("hex");
    expect(hashPhoneForMeta("+91 98765 43210")).toBe(expected);
  });
  it("returns null for empty input", () => {
    expect(hashPhoneForMeta("+")).toBeNull();
  });
});
