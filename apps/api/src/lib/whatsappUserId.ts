/**
 * Business-scoped WhatsApp user IDs (ADR-129). A customer who uses a WhatsApp
 * username may never share a phone number, so Meta identifies them with an ID
 * such as US.13491208655302741918. Until a number is known the contact keeps
 * `whatsapp:<id>` in phoneNumber, like the other channels' namespaced keys.
 */
const USER_ID = /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/;
const PREFIX = "whatsapp:";

export const isWhatsAppUserId = (value: unknown): value is string => typeof value === "string" && USER_ID.test(value);
export const whatsAppUserKey = (userId: string) => `${PREFIX}${userId}`;

/** The user ID held in a contact key or a send target; null for a phone number. */
export function whatsAppUserIdOf(address: string | null | undefined): string | null {
  if (!address) return null;
  const id = address.startsWith(PREFIX) ? address.slice(PREFIX.length) : address;
  return isWhatsAppUserId(id) ? id : null;
}

/** Meta takes a phone in `to` and a user ID in `recipient`, never both. */
export function metaAddressee(to: string): { to: string } | { recipient: string } {
  const recipient = whatsAppUserIdOf(to);
  return recipient ? { recipient } : { to };
}
