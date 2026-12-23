import { describe, expect, it } from "vitest";
import { contactChannel, contactDisplayName, contactIdentityLabel } from "./contactIdentity";

describe("contact channel identity", () => {
  it.each([
    ["INSTAGRAM", "instagram:account:sender", "Instagram account"],
    ["FACEBOOK", "facebook:page:sender", "Facebook Messenger account"],
    ["WEBCHAT", "webchat:session", "Website visitor"],
    ["TELEGRAM", "telegram:bot:-12345", "Telegram chat"],
  ])("labels %s identifiers as channel identities rather than phone numbers", (channel, phoneNumber, label) => {
    expect(contactIdentityLabel({ channel, phoneNumber })).toBe(label);
    expect(contactDisplayName({ channel, phoneNumber, name: phoneNumber })).toBe(label);
    expect(contactDisplayName({ channel, phoneNumber, name: "Mira" })).toBe("Mira");
    expect(contactChannel({ phoneNumber })).toBe(channel);
  });

  it("preserves existing WhatsApp numbers and names", () => {
    const contact = { name: "Asha", phoneNumber: "+919876543210", channel: "WHATSAPP" };
    expect(contactIdentityLabel(contact)).toBe(contact.phoneNumber);
    expect(contactDisplayName(contact)).toBe("Asha");
    expect(contactChannel({ phoneNumber: contact.phoneNumber })).toBe("WHATSAPP");
  });
});
