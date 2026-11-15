import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {} }));

import { needsPersonalization, personalizeParams, phoneKey, tierDailyLimit } from "./campaignPersonalize";

const contact = { phoneNumber: "+919810000001", name: "Asha Rao", customFields: JSON.stringify({ city: "Pune" }) };

describe("campaign personalization", () => {
  it("is only used when a value is a contact token or comes from a file", () => {
    expect(needsPersonalization({ bodyParams: ["Hello", "10%"] })).toBe(false);
    expect(needsPersonalization({ bodyParams: ["{{contact.first_name}}"] })).toBe(true);
    expect(needsPersonalization({ bodyParams: ["-"], recipientParams: { "919810000001": ["x"] } })).toBe(true);
  });

  it("fills contact tokens per person and keeps fixed text", () => {
    expect(personalizeParams({ bodyParams: ["{{contact.first_name}}", "{{contact.name}}", "{{contact.phone}}", "{{contact.field:city}}", "Diwali"] }, contact))
      .toEqual(["Asha", "Asha Rao", "+919810000001", "Pune", "Diwali"]);
  });

  it("uses a friendly fallback for missing names and '-' for empty fields", () => {
    expect(personalizeParams({ bodyParams: ["{{contact.first_name}}", "{{contact.field:city}}"] }, { phoneNumber: "+919810000002", name: "+919810000002" }))
      .toEqual(["there", "-"]);
  });

  it("lets a CSV value win at its position, matched by phone digits", () => {
    const a = { bodyParams: ["{{contact.first_name}}", "-"], recipientParams: { [phoneKey("+91 98100 00001")]: ["", "₹4,500\n due"] } };
    expect(personalizeParams(a, contact)).toEqual(["Asha", "₹4,500 due"]);
    expect(personalizeParams(a, { ...contact, phoneNumber: "+919999999999" })).toEqual(["Asha", "-"]);
  });

  it("reads Meta messaging tiers", () => {
    expect(tierDailyLimit("TIER_1K")).toBe(1000);
    expect(tierDailyLimit("TIER_250")).toBe(250);
    expect(tierDailyLimit("TIER_UNLIMITED")).toBeNull();
    expect(tierDailyLimit(null)).toBeNull();
  });
});
