import { type SupportedChannel } from "./channelAvailability";

interface ContactIdentity {
  phoneNumber: string;
  channel?: string;
  whatsappUsername?: string | null;
}

const WHATSAPP_ID = "whatsapp:";

/** True while a WhatsApp customer is known only by username (ADR-129). */
export const isUsernameOnly = (phoneNumber: string | null | undefined) => Boolean(phoneNumber?.startsWith(WHATSAPP_ID));

/** What to show where a phone number goes. */
export function phoneLabel(phoneNumber: string | null | undefined, username?: string | null): string {
  if (!isUsernameOnly(phoneNumber)) {
    const channel = phoneNumber?.split(":", 1)[0].toUpperCase() ?? "";
    return SOCIAL_IDENTITIES[channel as keyof typeof SOCIAL_IDENTITIES] ?? phoneNumber ?? "";
  }
  return username ? `@${username}` : "Number not shared";
}

const SOCIAL_IDENTITIES = {
  INSTAGRAM: "Instagram account",
  FACEBOOK: "Facebook Messenger account",
  WEBCHAT: "Website visitor",
  TELEGRAM: "Telegram chat",
} as const;

export function contactChannel(contact: ContactIdentity): SupportedChannel {
  if (contact.channel === "WHATSAPP") return "WHATSAPP";
  if (contact.channel === "INSTAGRAM" || contact.channel === "FACEBOOK" || contact.channel === "WEBCHAT" || contact.channel === "TELEGRAM") return contact.channel;
  // Older group-member responses omit channel, but retain the namespaced key.
  const prefix = contact.phoneNumber.split(":", 1)[0].toUpperCase();
  if (prefix === "INSTAGRAM" || prefix === "FACEBOOK" || prefix === "WEBCHAT" || prefix === "TELEGRAM") return prefix;
  return "WHATSAPP";
}

/** Provider-scoped sender/session IDs are not telephone numbers. */
export function contactIdentityLabel(contact: ContactIdentity): string {
  const channel = contactChannel(contact);
  return channel === "WHATSAPP" ? phoneLabel(contact.phoneNumber, contact.whatsappUsername) : SOCIAL_IDENTITIES[channel];
}

export function contactDisplayName(contact: ContactIdentity & { name: string }): string {
  return contact.name === contact.phoneNumber && contactChannel(contact) !== "WHATSAPP"
    ? contactIdentityLabel(contact)
    : contact.name;
}
