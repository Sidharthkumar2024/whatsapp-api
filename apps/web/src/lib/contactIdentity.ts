import { type SupportedChannel } from "./channelAvailability";

interface ContactIdentity {
  phoneNumber: string;
  channel?: string;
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
  return channel === "WHATSAPP" ? contact.phoneNumber : SOCIAL_IDENTITIES[channel];
}

export function contactDisplayName(contact: ContactIdentity & { name: string }): string {
  return contact.name === contact.phoneNumber && contactChannel(contact) !== "WHATSAPP"
    ? contactIdentityLabel(contact)
    : contact.name;
}
