import { describe, expect, it } from "vitest";
import { leadPhone, parseLeadXml, readLeadFields, responseTimes, sampleLead, templateParam, validLeadPath } from "./leadSourceParse";

describe("lead phone", () => {
  it.each([
    ["98100 00000", "+919810000000"], ["098100 00000", "+919810000000"], ["+91-98100-00000", "+919810000000"], ["919810000000", "+919810000000"],
    ["+1 415 555 2671", "+14155552671"], ["0044 20 7946 0958", "+442079460958"], ["98100 00000, 98200 00000", "+919810000000"],
  ])("reads %s", (raw, expected) => expect(leadPhone(raw)).toBe(expected));
  it.each([undefined, "", "12345", "not given", "1234567890"])("rejects %s", (raw) => expect(leadPhone(raw)).toBeNull());
});

describe("lead fields", () => {
  it("reads the IndiaMART push shape, including its own lead id", () => {
    expect(readLeadFields("INDIAMART", { CODE: 200, RESPONSE: { UNIQUE_QUERY_ID: "9", SENDER_NAME: "Asha", SENDER_MOBILE: "+91-9810000000", QUERY_PRODUCT_NAME: "Pumps", SENDER_CITY: "Pune", SUBJECT: "Need pumps" } }))
      .toEqual({ externalId: "9", name: "Asha", phone: "+91-9810000000", project: "Pumps", city: "Pune", message: "Need pumps" });
  });
  it("reads Meta's field_data rows and joins split names", () => {
    expect(readLeadFields("FACEBOOK_LEADS", { id: "5", field_data: [{ name: "phone_number", values: ["9810000000"] }, { name: "city", values: ["Pune"] }] })).toMatchObject({ phone: "9810000000", city: "Pune", externalId: "5" });
    expect(readLeadFields("OTHER", { first_name: "Asha", last_name: "Rao", mobile: 9810000000 })).toMatchObject({ name: "Asha Rao", phone: "9810000000" });
  });
  it("prefers a custom path and never reads inherited properties", () => {
    expect(readLeadFields("OTHER", { phone: "1", customer: { mobile: "9810000000" } }, { phone: "customer.mobile" }).phone).toBe("9810000000");
    expect(readLeadFields("OTHER", {}, { name: "constructor.name" }).name).toBeUndefined();
  });
  it("reads every sample lead with a usable phone", () => {
    for (const kind of ["99ACRES", "JUSTDIAL", "INDIAMART", "FACEBOOK_LEADS", "WEBSITE_FORM"] as const) {
      const fields = readLeadFields(kind, sampleLead(kind, "98100 00000"));
      expect(leadPhone(fields.phone)).toBe("+919810000000");
      expect(fields).toMatchObject({ name: "Sample Lead", city: "Pune" });
      expect(fields.externalId).toMatch(/^test-/);
    }
  });
});

it("reads flat XML without expanding entities", () => {
  expect(parseLeadXml(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><lead id="1"><name>Asha &amp; Co</name><mobile><![CDATA[9810000000]]></mobile><x>&a;</x></lead>`))
    .toEqual({ name: "Asha & Co", mobile: "9810000000", x: "&a;" });
});
it("keeps template parameters acceptable to Meta", () => {
  expect(templateParam("  two\n lines\t here ", "message")).toBe("two lines here");
  expect(templateParam("", "name")).toBe("there");
  expect(templateParam(undefined, "city")).toBe("-");
});
it("reports response times and validates paths", () => {
  expect(responseTimes([10, 20, 30, 40, 1000])).toEqual({ median: 30, p90: 1000 });
  expect(responseTimes([])).toEqual({ median: null, p90: null });
  expect(validLeadPath("customer.phones[0].value")).toBe(true);
  expect(validLeadPath("a..b")).toBe(false);
});
