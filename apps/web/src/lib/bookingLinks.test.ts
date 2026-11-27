import { describe, expect, it } from "vitest";
import { applyBookingLink, bookingLinkUrl, readBookingLink } from "./bookingLinks";

const services = [{ id: "cut" }, { id: "colour" }, { id: "spa" }];
const staff = [
  { id: "asha", serviceIds: ["cut", "colour"] },
  { id: "ravi", serviceIds: [] },
  { id: "meena", serviceIds: ["spa"] },
];

describe("readBookingLink", () => {
  it("reads service and person and drops anything odd", () => {
    expect(readBookingLink("?service=cut&person=asha")).toEqual({ service: "cut", person: "asha" });
    expect(readBookingLink("?service=<script>&person=")).toEqual({ service: null, person: null });
    expect(readBookingLink("")).toEqual({ service: null, person: null });
  });
});

describe("applyBookingLink", () => {
  it("shows everything without a link", () => {
    expect(applyBookingLink(services, staff, {})).toEqual({ services, staff, personId: "", stale: false });
  });

  it("narrows to one service and the people who do it", () => {
    const r = applyBookingLink(services, staff, { service: "spa" });
    expect(r.services.map((s) => s.id)).toEqual(["spa"]);
    expect(r.staff.map((p) => p.id)).toEqual(["ravi", "meena"]);
    expect(r.personId).toBe("");
  });

  it("fixes one person and shows only their services", () => {
    const r = applyBookingLink(services, staff, { person: "asha" });
    expect(r.services.map((s) => s.id)).toEqual(["cut", "colour"]);
    expect(r.staff.map((p) => p.id)).toEqual(["asha"]);
    expect(r.personId).toBe("asha");
  });

  it("combines a person and one of their services", () => {
    const r = applyBookingLink(services, staff, { person: "asha", service: "colour" });
    expect(r).toMatchObject({ personId: "asha", stale: false });
    expect(r.services.map((s) => s.id)).toEqual(["colour"]);
  });

  it("falls back to the full page for links that no longer match", () => {
    expect(applyBookingLink(services, staff, { service: "gone" })).toMatchObject({ services, stale: true });
    expect(applyBookingLink(services, staff, { person: "left" })).toMatchObject({ services, staff, personId: "", stale: true });
    // Asha does not do spa: the service part is ignored, her own services stay.
    expect(applyBookingLink(services, staff, { person: "asha", service: "spa" })).toMatchObject({ personId: "asha", stale: true });
  });
});

describe("bookingLinkUrl", () => {
  it("builds plain and narrowed links", () => {
    expect(bookingLinkUrl("https://app.example", "t1")).toBe("https://app.example/book/t1");
    expect(bookingLinkUrl("https://app.example", "t1", { service: "cut", person: "asha" })).toBe("https://app.example/book/t1?service=cut&person=asha");
  });
});
