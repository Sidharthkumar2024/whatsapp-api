import { describe, expect, it } from "vitest";
import {
  extractInboundLocation,
  extractInboundContacts,
  extractInboundReaction,
  describeInbound,
  mapsLink,
} from "./whatsappInboundParse.service";

describe("extractInboundLocation", () => {
  it("reads coordinates + optional name/address", () => {
    expect(
      extractInboundLocation({
        type: "location",
        location: { latitude: 19.07, longitude: 72.87, name: "Cafe", address: "Bandra" },
      }),
    ).toEqual({ latitude: 19.07, longitude: 72.87, name: "Cafe", address: "Bandra" });
  });
  it("returns null without valid coordinates", () => {
    expect(extractInboundLocation({ type: "location" })).toBeNull();
    expect(extractInboundLocation({ type: "location", location: { name: "x" } })).toBeNull();
    expect(extractInboundLocation({ type: "text" })).toBeNull();
  });
});

describe("extractInboundContacts", () => {
  it("maps each contact to a name + first phone (wa_id fallback)", () => {
    expect(
      extractInboundContacts({
        type: "contacts",
        contacts: [
          { name: { formatted_name: "Asha Rao" }, phones: [{ phone: "+911234567890" }] },
          { name: { first_name: "Ravi", last_name: "K" }, phones: [{ wa_id: "919000000000" }] },
        ],
      }),
    ).toEqual([
      { name: "Asha Rao", phone: "+911234567890" },
      { name: "Ravi K", phone: "919000000000" },
    ]);
  });
  it("falls back to a placeholder name and null phone", () => {
    expect(extractInboundContacts({ type: "contacts", contacts: [{}] })).toEqual([
      { name: "Unknown contact", phone: null },
    ]);
    expect(extractInboundContacts({ type: "contacts", contacts: [] })).toBeNull();
    expect(extractInboundContacts({ type: "text" })).toBeNull();
  });
});

describe("extractInboundReaction", () => {
  it("reads the reacted message id + emoji", () => {
    expect(
      extractInboundReaction({ type: "reaction", reaction: { message_id: "wamid.X", emoji: "👍" } }),
    ).toEqual({ messageId: "wamid.X", emoji: "👍" });
  });
  it("treats an empty emoji as a removed reaction", () => {
    expect(
      extractInboundReaction({ type: "reaction", reaction: { message_id: "wamid.X", emoji: "" } }),
    ).toEqual({ messageId: "wamid.X", emoji: null });
  });
  it("returns null without a message id", () => {
    expect(extractInboundReaction({ type: "reaction", reaction: { emoji: "👍" } })).toBeNull();
  });
});

describe("describeInbound", () => {
  it("renders a location as a labelled maps link", () => {
    const out = describeInbound({
      type: "location",
      location: { latitude: 19.07, longitude: 72.87, name: "Cafe" },
    });
    expect(out).toBe(`📍 Cafe\n${mapsLink(19.07, 72.87)}`);
  });
  it("renders contacts as one line each", () => {
    expect(
      describeInbound({
        type: "contacts",
        contacts: [{ name: { formatted_name: "Asha" }, phones: [{ phone: "+91123" }] }],
      }),
    ).toBe("👤 Asha (+91123)");
  });
  it("renders a reaction and a removal", () => {
    expect(describeInbound({ type: "reaction", reaction: { message_id: "m", emoji: "❤️" } })).toBe("Reacted ❤️");
    expect(describeInbound({ type: "reaction", reaction: { message_id: "m", emoji: "" } })).toBe("Removed a reaction");
  });
  it("returns null for types it doesn't own", () => {
    expect(describeInbound({ type: "text" })).toBeNull();
    expect(describeInbound({ type: "image" })).toBeNull();
  });
});
