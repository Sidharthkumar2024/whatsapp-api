// =====================================================================
// Public API sends and number choice (ADR-088).
//
// Which number: a key tied to a number ("Sends from") always uses it and
// refuses any other (403 NUMBER_NOT_ALLOWED). Other keys use the number a
// call names in `wabaNumberId`, or the account's main number.
//
// Free-form text: only inside the 24-hour window — the contact's latest
// message to that number is less than 24 hours old — else 409
// WINDOW_CLOSED. Opted-out contacts get 403 OPTED_OUT. The send itself goes
// through sendConversationReply: compliance check, wallet check, send
// throttle, provider send, then the ledger debit.
// =====================================================================
import { ConversationChannel, prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { isReplyWindowOpen } from "../lib/whatsappReplyWindow";
import { sendConversationReply } from "./conversationSend.service";
import { normalizePhone } from "./templateSend.service";

/** Pure: the number a call may use. `numberId: null` means the main number. */
export function chooseApiNumber(
  keyNumberId: string | null | undefined,
  requested: string | undefined,
): { ok: true; numberId: string | null } | { ok: false } {
  if (keyNumberId) return !requested || requested === keyNumberId ? { ok: true, numberId: keyNumberId } : { ok: false };
  return { ok: true, numberId: requested ?? null };
}

/**
 * The WhatsApp number row to send from, or null for the main number.
 * A key tied to a number that was removed or turned off is refused rather
 * than falling back to another number.
 */
export async function resolveApiNumber(
  tenantId: string,
  keyNumberId: string | null | undefined,
  requested: string | undefined,
): Promise<string | null> {
  const choice = chooseApiNumber(keyNumberId, requested);
  if (!choice.ok) {
    throw new ApiError(ErrorCodes.NUMBER_NOT_ALLOWED, 403, "This API key can only use its own WhatsApp number.");
  }
  if (!choice.numberId) return null;
  const number = await prisma.wabaNumber.findFirst({
    where: { id: choice.numberId, tenantId },
    select: { id: true, status: true },
  });
  if (number?.status === "ACTIVE") return number.id;
  if (keyNumberId) {
    throw new ApiError(ErrorCodes.NUMBER_NOT_ALLOWED, 403, "This API key's WhatsApp number was removed or turned off. Tie the key to another number.");
  }
  throw new ApiError(ErrorCodes.NUMBER_NOT_FOUND, 404, "No active WhatsApp number with this wabaNumberId in this account.");
}

/**
 * Conversations on one number (null = the main number). Chats saved before
 * an account had several numbers have no number and count as the main one.
 * An unknown number matches nothing.
 */
export async function conversationNumberScope(tenantId: string, wabaNumberId: string | null): Promise<Prisma.ConversationWhereInput> {
  const number = await prisma.wabaNumber.findFirst({
    where: wabaNumberId ? { id: wabaNumberId, tenantId } : { tenantId, isPrimary: true },
    select: { id: true, isPrimary: true },
  });
  if (!number) return wabaNumberId ? { id: { in: [] } } : { wabaNumberId: null };
  return number.isPrimary ? { OR: [{ wabaNumberId: number.id }, { wabaNumberId: null }] } : { wabaNumberId: number.id };
}

export interface ApiTextResult {
  messageId: string;
  metaMessageId: string;
  contactId: string;
  conversationId: string;
  wabaNumberId: string | null;
}

export async function sendApiText(args: {
  tenantId: string;
  phoneNumber: string;
  text: string;
  keyNumberId: string | null | undefined;
  requestedNumberId?: string;
  keyName?: string;
}): Promise<ApiTextResult> {
  const phoneNumber = normalizePhone(args.phoneNumber);
  const numberId = await resolveApiNumber(args.tenantId, args.keyNumberId, args.requestedNumberId);
  const closed = () => new ApiError(
    ErrorCodes.WINDOW_CLOSED,
    409,
    "This contact hasn't messaged this number in the last 24 hours. Send an approved template instead.",
  );

  const contact = await prisma.contact.findUnique({
    where: { tenantId_phoneNumber: { tenantId: args.tenantId, phoneNumber } },
    select: { id: true, optedOut: true },
  });
  if (!contact) throw closed();
  if (contact.optedOut) throw new ApiError(ErrorCodes.OPTED_OUT, 403, "Contact has opted out; cannot send.");

  const scope = await conversationNumberScope(args.tenantId, numberId);
  const conversation = await prisma.conversation.findFirst({
    where: { tenantId: args.tenantId, contactId: contact.id, channel: ConversationChannel.WHATSAPP, AND: [scope] },
    orderBy: [{ lastInboundAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    select: { id: true, lastInboundAt: true, wabaNumberId: true },
  });
  if (!conversation || !isReplyWindowOpen(conversation.lastInboundAt)) throw closed();

  const sent = await sendConversationReply({
    tenantId: args.tenantId,
    conversationId: conversation.id,
    body: args.text,
    reason: `Public API text (key ${args.keyName ?? "API"})`.slice(0, 200),
  });
  const now = new Date();
  await prisma.conversation.updateMany({
    where: { id: conversation.id, tenantId: args.tenantId },
    data: { lastMessageAt: now, lastOutboundAt: now },
  });
  return {
    messageId: sent.message.id,
    metaMessageId: sent.metaMessageId,
    contactId: contact.id,
    conversationId: conversation.id,
    wabaNumberId: conversation.wabaNumberId,
  };
}
