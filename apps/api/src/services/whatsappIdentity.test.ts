import { describe, expect, it } from "vitest";
import { metaAddressee, whatsAppUserIdOf } from "../lib/whatsappUserId";
import { hashPhoneForMeta } from "./metaContactFields";
import { normalizeSmsRecipient } from "./smsRecipient";
import { readWhatsAppSender, sharedOwnPhone } from "./whatsappIdentity.service";

const userId = "IN.13491208655302741918";

describe("WhatsApp user IDs", () => {
  it("sends a user ID as recipient and a phone as to", () => {
    expect(metaAddressee(`whatsapp:${userId}`)).toEqual({ recipient: userId });
    expect(metaAddressee("919000010001")).toEqual({ to: "919000010001" });
  });

  it("never treats a user ID as a telephone number elsewhere", () => {
    expect(whatsAppUserIdOf("+919000010001")).toBeNull();
    expect(whatsAppUserIdOf("webchat:abc")).toBeNull();
    expect(normalizeSmsRecipient(`whatsapp:${userId}`)).toBeNull();
    expect(hashPhoneForMeta(`whatsapp:${userId}`)).toBeNull();
  });

  it("reads a username customer with no phone", () => {
    expect(readWhatsAppSender({ type: "text", from_user_id: userId }, [{ user_id: userId, profile: { name: "Asha", username: "@asha.k" } }]))
      .toEqual({ phone: null, userId, username: "asha.k", name: "Asha" });
  });

  it("refuses a sender Meta did not identify", () => {
    expect(readWhatsAppSender({ type: "text" }, [])).toBeNull();
    expect(readWhatsAppSender({ type: "text", from: "undefined", from_user_id: "bad id" }, [])).toBeNull();
  });

  it("takes the customer's own shared number, never a forwarded card", () => {
    const card = (origin: string) => ({ type: "contacts", contacts: [{ origin, phones: [{ phone: "+91 90000 10001", wa_id: "919000010001" }] }] });
    expect(sharedOwnPhone(card("contact_request"))).toBe("919000010001");
    expect(sharedOwnPhone(card("other"))).toBeNull();
  });
});
