import { prisma } from "@nexaflow/db";
import { isWhatsAppUserId, whatsAppUserKey } from "../lib/whatsappUserId";

/** Who sent a WhatsApp message: a phone number, a business-scoped user ID, or both (ADR-129). */
export interface WhatsAppSender { phone: string | null; userId: string | null; username: string | null; name: string | null }

interface MetaContact { wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } }
interface MetaMessage {
  type?: string; from?: string; from_user_id?: string;
  contacts?: Array<{ origin?: string; phones?: Array<{ phone?: string; wa_id?: string }> }>;
  system?: { type?: string; user_id?: string; previous_user_id?: string };
}

const PHONE = /^[1-9]\d{6,14}$/;
const text = (value: unknown, max: number) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

/** The customer's own number, sent by tapping "Share phone number". A card they forward has another origin. */
export function sharedOwnPhone(message: MetaMessage): string | null {
  if (message.type !== "contacts") return null;
  const card = message.contacts?.find(({ origin }) => origin === "contact_request");
  const digits = (card?.phones?.[0]?.wa_id ?? card?.phones?.[0]?.phone ?? "").replace(/\D/g, "");
  return PHONE.test(digits) ? digits : null;
}

/** Null when Meta sent nothing that identifies the customer. */
export function readWhatsAppSender(message: MetaMessage, contacts: MetaContact[] | undefined): WhatsAppSender | null {
  const from = typeof message.from === "string" && PHONE.test(message.from) ? message.from : null;
  const userId = isWhatsAppUserId(message.from_user_id) ? message.from_user_id : null;
  if (!from && !userId) return null;
  const entry = contacts?.find(contact => (from && contact.wa_id === from) || (userId && contact.user_id === userId));
  return {
    phone: from ?? sharedOwnPhone(message), userId,
    username: text(entry?.profile?.username, 64)?.replace(/^@/, "") ?? null, name: text(entry?.profile?.name, 200),
  };
}

const select = {
  id: true, tenantId: true, phoneNumber: true, name: true, tags: true, optedOut: true, optedOutAt: true, aiScore: true, createdAt: true,
  whatsappUserId: true, whatsappUsername: true,
} as const;
const isConflict = (error: unknown) => (error as { code?: string })?.code === "P2002";

/**
 * Finds or creates the one contact for this sender. When a number becomes known
 * the username-only contact takes it; if that number already has a contact, the
 * username-only one is linked under it, and its opt-out is kept.
 */
export async function resolveWhatsAppContact(tenantId: string, sender: WhatsAppSender, source: string) {
  const now = new Date();
  const { phone, userId, username } = sender;
  const identity = { ...(userId ? { whatsappUserId: userId } : {}), ...(username ? { whatsappUsername: username } : {}) };
  const phoneNumber = phone ? `+${phone}` : null;
  const key = userId ? whatsAppUserKey(userId) : null;

  const byPhone = phoneNumber
    ? await prisma.contact.findUnique({ where: { tenantId_phoneNumber: { tenantId, phoneNumber } }, select }) : null;
  const byKey = key ? await prisma.contact.findUnique({ where: { tenantId_phoneNumber: { tenantId, phoneNumber: key } }, select: { ...select, mergedIntoId: true } }) : null;

  let keptOptOut = {};
  if (byPhone && byKey && !byKey.mergedIntoId) {
    if (byKey.optedOut && !byPhone.optedOut) keptOptOut = { optedOut: true, optedOutAt: byKey.optedOutAt ?? now };
    await prisma.contact.updateMany({ where: { id: byKey.id, tenantId }, data: { mergedIntoId: byPhone.id } });
  }

  // Known only by ID today, but an earlier message may have carried the number.
  const known = userId && !phoneNumber
    ? await prisma.contact.findFirst({ where: { tenantId, whatsappUserId: userId, mergedIntoId: null }, orderBy: { createdAt: "asc" }, select }) : null;
  const current = byPhone ? null : known ?? byKey;
  if (current) {
    try {
      const contact = await prisma.contact.update({
        where: { id: current.id, tenantId }, data: { lastInteractionAt: now, ...identity, ...(phoneNumber ? { phoneNumber } : {}) }, select,
      });
      return { contact, existed: true };
    } catch (error) {
      // Another delivery just saved this number: use that contact.
      if (phoneNumber && isConflict(error)) return resolveWhatsAppContact(tenantId, sender, source);
      throw error;
    }
  }

  const address = phoneNumber ?? key!;
  const contact = await prisma.contact.upsert({
    where: { tenantId_phoneNumber: { tenantId, phoneNumber: address } },
    update: { lastInteractionAt: now, ...identity, ...keptOptOut },
    create: {
      tenantId, phoneNumber: address, name: sender.name ?? (username ? `@${username}` : phone ?? "WhatsApp user"),
      tags: [], source, lastInteractionAt: now, ...identity,
    },
  });
  return { contact, existed: Boolean(byPhone) };
}

/** Meta issues a new ID when a customer changes number. The chat must follow it. */
export async function applyUserIdChange(tenantId: string, message: MetaMessage): Promise<void> {
  const previous = message.system?.previous_user_id;
  const next = message.system?.user_id ?? message.from_user_id;
  if (message.type !== "system" || !isWhatsAppUserId(previous) || !isWhatsAppUserId(next) || previous === next) return;
  await prisma.contact.updateMany({ where: { tenantId, whatsappUserId: previous }, data: { whatsappUserId: next } });
  try {
    await prisma.contact.updateMany({ where: { tenantId, phoneNumber: whatsAppUserKey(previous) }, data: { phoneNumber: whatsAppUserKey(next) } });
  } catch (error) {
    // The new ID already wrote to us, so it has its own contact.
    if (!isConflict(error)) throw error;
  }
}
