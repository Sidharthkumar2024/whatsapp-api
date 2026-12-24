import { isWhatsAppUserId } from "../lib/whatsappUserId";
import { resolveWhatsAppContact } from "./whatsappIdentity.service";
import { emitWebhookEvent } from "./webhook.service";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus } from "@nexaflow/shared";
import { z } from "zod";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { emitToConversation } from "../lib/realtime";
import { detectInboundOptIn, isOptOutKeyword } from "./optIn.service";
import { resolveInboundNumber, resolveSendIdentity } from "./wabaNumber.service";
import { activeWhatsAppConversationScope, findActiveWhatsAppConversation, withWhatsAppConversationTransaction } from "./whatsappConversation.service";
import { describeInbound } from "./whatsappInboundParse.service";
import { downloadWhatsAppMedia, extractInboundMedia } from "./whatsappMediaDownload.service";

// A number can stay in the WhatsApp Business app while it is connected here
// (Meta calls this coexistence). Three webhook fields feed it: the phone's
// contacts, up to six months of chats, and every message typed on the phone.
// None of them may start a bot, charge a wallet, record consent or open the
// 24-hour reply window: they are records of things that already happened.

export const BUSINESS_APP_FIELDS = new Set(["smb_app_state_sync", "history", "smb_message_echoes"]);
/** Meta closes the one-time import 24 hours after the number is connected. */
const SYNC_WINDOW_MS = 24 * 60 * 60 * 1000;
const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const HISTORY_DECLINED = 2593109;
export type BusinessAppSyncType = "contacts" | "history";
const SYNC = {
  contacts: { column: "appContactsRequestedAt", meta: "smb_app_state_sync" },
  history: { column: "appHistoryRequestedAt", meta: "history" },
} as const;

const waId = z.string().regex(/^[1-9]\d{6,14}$/);
const metadata = z.object({ phone_number_id: z.string().regex(/^\d{1,32}$/) });
const message = z.object({
  id: z.string().min(1).max(500),
  from: z.string().max(30).optional(),
  to: z.string().max(30).optional(),
  to_user_id: z.string().max(140).optional(),
  timestamp: z.union([z.string(), z.number()]).optional(),
  type: z.string().max(60),
  text: z.object({ body: z.string().optional() }).optional(),
  history_context: z.object({ status: z.string().optional() }).optional(),
}).passthrough();
type AppMessage = z.infer<typeof message>;
const historyValue = z.object({
  metadata,
  history: z.array(z.object({
    metadata: z.object({ progress: z.coerce.number().min(0).max(100).optional() }).optional(),
    threads: z.array(z.object({ id: z.string().max(60), messages: z.array(z.unknown()).default([]) })).optional(),
    errors: z.array(z.object({ code: z.coerce.number() })).optional(),
  })).default([]),
});
const contactsValue = z.object({
  metadata,
  state_sync: z.array(z.object({
    type: z.string(),
    action: z.string().optional(),
    contact: z.object({ full_name: z.string().optional(), first_name: z.string().optional(), phone_number: z.string().optional() }).optional(),
  })).default([]),
});
const echoesValue = z.object({ metadata, message_echoes: z.array(z.unknown()).default([]) });

/** Reads which phone of this account is in the Business app. Meta's popup may leave the phone id out. */
export async function findBusinessAppPhone(input: { wabaId: string; accessToken: string; phoneNumberId?: string }): Promise<{ phoneNumberId: string; onBusinessApp: boolean }> {
  const query = new URLSearchParams({ fields: "id,is_on_biz_app,platform_type", limit: "100" });
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(input.wabaId)}/phone_numbers?${query}`, {
    headers: { Authorization: `Bearer ${input.accessToken}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const body = await response?.json().catch(() => null) as { data?: Array<{ id?: string; is_on_biz_app?: boolean }> } | null;
  if (!response?.ok || !Array.isArray(body?.data)) {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta could not confirm the WhatsApp Business app number. Try again shortly.");
  }
  const phones = body.data.filter((phone): phone is { id: string; is_on_biz_app?: boolean } => typeof phone?.id === "string");
  if (input.phoneNumberId) {
    const phone = phones.find(({ id }) => id === input.phoneNumberId);
    return { phoneNumberId: input.phoneNumberId, onBusinessApp: phone?.is_on_biz_app === true };
  }
  const onApp = phones.filter(phone => phone.is_on_biz_app === true);
  if (onApp.length !== 1) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, onApp.length
      ? "This WhatsApp account has more than one Business app number. Contact support to choose the right one."
      : "Meta has not linked a WhatsApp Business app number yet. Finish the steps on your phone, then connect again.");
  }
  return { phoneNumberId: onApp[0].id, onBusinessApp: true };
}

/** Saves the link and asks Meta for contacts and chats. A failed request can be retried for 24 hours. */
export async function startBusinessApp(tenantId: string, phoneNumberId: string) {
  const { count } = await prisma.wabaNumber.updateMany({
    where: { tenantId, phoneNumberId, OR: [{ onBusinessApp: false }, { appDisconnectedAt: { not: null } }] },
    data: {
      onBusinessApp: true, appConnectedAt: new Date(), appDisconnectedAt: null, appContactsRequestedAt: null,
      appHistoryRequestedAt: null, appContactsAdded: 0, appHistoryProgress: null, appHistoryDeclined: false,
    },
  });
  const number = await prisma.wabaNumber.findFirst({ where: { tenantId, phoneNumberId }, select: { id: true } });
  // Refreshing access to a number that never left the app must not import again.
  if (!number || !count) return;
  for (const type of ["contacts", "history"] as const) {
    await requestBusinessAppSync(tenantId, number.id, type)
      .catch(() => console.warn("[business-app] import request failed; it can be retried", { type }));
  }
}

export async function requestBusinessAppSync(tenantId: string, numberId: string, type: BusinessAppSyncType) {
  const number = await prisma.wabaNumber.findFirst({ where: { id: numberId, tenantId, onBusinessApp: true }, select: { appConnectedAt: true, appDisconnectedAt: true } });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp Business app number not found.");
  if (number.appDisconnectedAt) throw new ApiError(ErrorCodes.CONFLICT, 409, "This number was disconnected in the WhatsApp Business app. Connect it again first.");
  if (!number.appConnectedAt || Date.now() - number.appConnectedAt.getTime() > SYNC_WINDOW_MS) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Meta allows this import only in the first 24 hours. To import again, disconnect the number in the WhatsApp Business app and connect it again.");
  }
  const identity = await resolveSendIdentity(tenantId, numberId);
  if (!identity) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect this number to Meta first.");
  const { column, meta } = SYNC[type];
  const at = new Date();
  // Meta accepts each import once, so only one caller may ask.
  const claimed = await prisma.wabaNumber.updateMany({ where: { id: numberId, tenantId, [column]: null }, data: { [column]: at } });
  if (claimed.count !== 1) return { requested: true };
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(identity.phoneNumberId)}/smb_app_data`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${identity.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", sync_type: meta }),
  }).catch(() => null);
  if (!response?.ok) {
    await prisma.wabaNumber.updateMany({ where: { id: numberId, tenantId, [column]: at }, data: { [column]: null } });
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta did not start the import. Try again.");
  }
  return { requested: true };
}

type Receiving = { tenantId: string; numberId: string; phoneNumberId: string };
type FollowUp = () => Promise<void>;

/** Saves one signed change. Throwing makes Meta deliver it again. Returned work runs after the reply to Meta. */
export async function ingestBusinessAppChange(field: string, value: unknown): Promise<FollowUp[]> {
  const parsed = (field === "history" ? historyValue : field === "smb_app_state_sync" ? contactsValue : echoesValue).safeParse(value);
  if (!parsed.success) return [];
  const { phone_number_id: phoneNumberId } = parsed.data.metadata;
  const owner = await resolveInboundNumber(phoneNumberId);
  if (!owner?.wabaNumberId) return [];
  const receiving = { tenantId: owner.tenantId, numberId: owner.wabaNumberId, phoneNumberId };
  if (field === "history") return saveHistory(receiving, parsed.data as z.infer<typeof historyValue>);
  if (field === "smb_app_state_sync") return saveContacts(receiving, parsed.data as z.infer<typeof contactsValue>);
  return saveEchoes(receiving, parsed.data as z.infer<typeof echoesValue>);
}

/** A phone book entry is not consent, so optedInAt stays empty. Removing one on the phone deletes nothing here. */
async function saveContacts({ tenantId, numberId }: Receiving, value: z.infer<typeof contactsValue>): Promise<FollowUp[]> {
  const people = new Map<string, string>();
  for (const { type, action, contact } of value.state_sync) {
    const digits = contact?.phone_number?.replace(/\D/g, "");
    if (type !== "contact" || action === "remove" || !waId.safeParse(digits).success) continue;
    const name = (contact?.full_name || contact?.first_name || "").trim().slice(0, 200);
    people.set(`+${digits}`, name || `+${digits}`);
  }
  if (!people.size) return [];
  const phones = [...people.keys()];
  const [tenant, total, saved] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { contactLimit: true } }),
    prisma.contact.count({ where: { tenantId } }),
    prisma.contact.findMany({ where: { tenantId, phoneNumber: { in: phones } }, select: { id: true, name: true, phoneNumber: true } }),
  ]);
  const known = new Set(saved.map(contact => contact.phoneNumber));
  const room = tenant?.contactLimit && tenant.contactLimit > 0 ? Math.max(0, tenant.contactLimit - total) : Infinity;
  const fresh = phones.filter(phone => !known.has(phone)).slice(0, room === Infinity ? undefined : room);
  const added = fresh.length ? await prisma.contact.createMany({
    data: fresh.map(phoneNumber => ({ tenantId, phoneNumber, name: people.get(phoneNumber)!, tags: [], source: "WHATSAPP" })), skipDuplicates: true,
  }) : { count: 0 };
  // Fill in names we only knew as a number. A name saved by the team stays.
  for (const contact of saved) {
    const name = people.get(contact.phoneNumber)!;
    if (contact.name.replace(/\D/g, "") === contact.phoneNumber.slice(1) && name !== contact.phoneNumber) {
      await prisma.contact.updateMany({ where: { id: contact.id, tenantId, name: contact.name }, data: { name } });
    }
  }
  if (added.count) await prisma.wabaNumber.updateMany({ where: { id: numberId, tenantId }, data: { appContactsAdded: { increment: added.count } } });
  return [];
}

function sentAt(value: AppMessage["timestamp"], now: Date) {
  const at = Number(value) * 1000;
  return Number.isSafeInteger(at) && at > 0 && at <= now.getTime() ? new Date(at) : now;
}

function contentOf(item: AppMessage): string | null {
  if (item.type === "media_placeholder") return "Photo or file shared in the WhatsApp Business app";
  // Edits and deletions refer to another message; showing them as new ones would mislead.
  if (["edit", "revoke", "errors", "unsupported"].includes(item.type)) return null;
  const caption = (item[item.type] as { caption?: unknown } | undefined)?.caption;
  return item.text?.body ?? describeInbound(item as Parameters<typeof describeInbound>[0]) ?? (typeof caption === "string" && caption ? caption : `[${item.type}]`);
}

const HISTORY_STATUS: Record<string, MessageStatus> = {
  ERROR: MessageStatus.FAILED, PENDING: MessageStatus.SENT, SENT: MessageStatus.SENT,
  DELIVERED: MessageStatus.DELIVERED, READ: MessageStatus.READ, PLAYED: MessageStatus.READ,
};

function messagesOf(items: unknown[]) {
  return items.flatMap(item => { const parsed = message.safeParse(item); return parsed.success ? [parsed.data] : []; });
}

/** Finds or opens this customer's thread on the number, without routing it to an agent. */
async function openThread(tx: Prisma.TransactionClient, { tenantId, numberId, phoneNumberId }: Receiving, contactId: string) {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true } });
  const scope = activeWhatsAppConversationScope(tenantId, contactId);
  const existing = await findActiveWhatsAppConversation(tx, scope, numberId, tenant?.wabaPhoneNumber === phoneNumberId);
  const select = { id: true, lastMessageAt: true, lastInboundAt: true, lastOutboundAt: true } as const;
  return existing
    ? tx.conversation.update({ where: { id: existing.id, tenantId }, data: { wabaNumberId: existing.wabaNumberId ?? numberId }, select })
    : tx.conversation.create({ data: { ...scope, wabaNumberId: numberId }, select });
}

const later = (a: Date | null, b: Date | null) => (!a || (b && b > a) ? b : a);

async function customer(tenantId: string, digits: string) {
  const phoneNumber = `+${digits}`;
  return prisma.contact.upsert({
    where: { tenantId_phoneNumber: { tenantId, phoneNumber } }, update: {},
    create: { tenantId, phoneNumber, name: phoneNumber, tags: [], source: "WHATSAPP" },
    select: { id: true, optedInAt: true, optedOut: true },
  });
}

async function saveHistory(receiving: Receiving, value: z.infer<typeof historyValue>): Promise<FollowUp[]> {
  const { tenantId, numberId } = receiving;
  const now = new Date();
  const followUps: FollowUp[] = [];
  let progress: number | undefined;
  let declined = false;
  for (const chunk of value.history) {
    if (chunk.errors?.some(({ code }) => code === HISTORY_DECLINED)) declined = true;
    if (chunk.metadata?.progress !== undefined) progress = Math.max(progress ?? 0, Math.round(chunk.metadata.progress));
    for (const thread of chunk.threads ?? []) {
      if (!waId.safeParse(thread.id).success) continue;
      const items = messagesOf(thread.messages).flatMap(item => { const content = contentOf(item); return content === null ? [] : [{ item, content, at: sentAt(item.timestamp, now) }]; });
      if (!items.length) continue;
      const contact = await customer(tenantId, thread.id);
      const conversationId = await withWhatsAppConversationTransaction(async tx => {
        const conversation = await openThread(tx, receiving, contact.id);
        await tx.message.createMany({ skipDuplicates: true, data: items.map(({ item, content, at }) => {
          const inbound = item.from === thread.id;
          const status = inbound ? MessageStatus.READ : HISTORY_STATUS[item.history_context?.status?.toUpperCase() ?? ""] ?? MessageStatus.SENT;
          return {
            conversationId: conversation.id, metaMessageId: item.id, content, status, createdAt: at,
            direction: inbound ? MessageDirection.INBOUND : MessageDirection.OUTBOUND,
            // Already seen on the phone, so it is not unread work here.
            readAt: inbound || status === MessageStatus.READ ? at : null,
            sentFromApp: !inbound, inboxHumanReply: inbound ? false : null,
          };
        }) });
        const newest = items.reduce<Date | null>((latest, { at }) => later(latest, at), null);
        const newestOut = items.reduce<Date | null>((latest, { item, at }) => item.from === thread.id ? latest : later(latest, at), null);
        const newestIn = items.reduce<Date | null>((latest, { item, at }) => item.from === thread.id ? later(latest, at) : latest, null);
        // Meta's reply window opens only with a message after connecting, so an
        // imported one is dated outside it, and as answered when the shop wrote before.
        const importedInboundAt = newestIn && new Date(Math.min(newestIn.getTime(), newestOut?.getTime() ?? Infinity, now.getTime() - REPLY_WINDOW_MS));
        await tx.conversation.update({ where: { id: conversation.id, tenantId }, data: {
          ...(!conversation.lastInboundAt && importedInboundAt ? { lastInboundAt: importedInboundAt } : {}),
          lastMessageAt: later(conversation.lastMessageAt, newest), lastOutboundAt: later(conversation.lastOutboundAt, newestOut),
        } });
        return conversation.id;
      });
      // Honour a STOP the customer sent on the phone, unless they agreed again later.
      const choice = items.filter(({ item }) => item.from === thread.id && (isOptOutKeyword(item.text?.body) || detectInboundOptIn(item.text?.body)))
        .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
      if (choice && isOptOutKeyword(choice.item.text?.body) && !contact.optedOut && (!contact.optedInAt || contact.optedInAt < choice.at)) {
        await prisma.contact.updateMany({ where: { id: contact.id, tenantId, optedOut: false }, data: { optedOut: true, optedOutAt: choice.at } });
      }
      for (const { item } of items) followUps.push(...mediaFollowUp(receiving, conversationId, item));
    }
  }
  if (declined || progress !== undefined) {
    // Chunks can arrive out of order; progress only moves forward.
    await prisma.wabaNumber.updateMany({
      where: { id: numberId, tenantId, ...(declined ? {} : { OR: [{ appHistoryProgress: null }, { appHistoryProgress: { lt: progress } }] }) },
      data: declined ? { appHistoryDeclined: true } : { appHistoryProgress: progress },
    });
  }
  return followUps;
}

/** A message typed on the phone: shown in the thread as a human reply. Meta does not charge for it, so nothing is debited. */
async function saveEchoes(receiving: Receiving, value: z.infer<typeof echoesValue>): Promise<FollowUp[]> {
  const { tenantId } = receiving;
  const followUps: FollowUp[] = [];
  for (const item of messagesOf(value.message_echoes)) {
    const to = item.to?.replace(/\D/g, "") ?? "";
    const content = contentOf(item);
    const phone = waId.safeParse(to).success ? to : null;
    const userId = isWhatsAppUserId(item.to_user_id) ? item.to_user_id : null;
    if (content === null || (!phone && !userId)) continue;
    const contact = userId
      ? (await resolveWhatsAppContact(tenantId, { phone, userId, username: null, name: null }, "WHATSAPP")).contact
      : await customer(tenantId, to);
    const at = sentAt(item.timestamp, new Date());
    const conversationId = await withWhatsAppConversationTransaction(async tx => {
      if (await tx.message.findUnique({ where: { metaMessageId: item.id }, select: { id: true } })) return null;
      const conversation = await openThread(tx, receiving, contact.id);
      await tx.message.create({ data: {
        conversationId: conversation.id, metaMessageId: item.id, content, createdAt: at,
        direction: MessageDirection.OUTBOUND, status: MessageStatus.SENT, sentFromApp: true, inboxHumanReply: true,
      } });
      await tx.conversation.update({ where: { id: conversation.id, tenantId }, data: {
        lastMessageAt: later(conversation.lastMessageAt, at), lastOutboundAt: later(conversation.lastOutboundAt, at),
      } });
      return conversation.id;
    });
    if (!conversationId) continue;
    followUps.push(async () => { emitToConversation(tenantId, conversationId, "conversation:updated", { conversationId, lastMessageAt: at.toISOString() }); });
    followUps.push(() => emitWebhookEvent(tenantId, "MESSAGE_ECHO", {
      conversationId, contactId: contact.id, providerMessageId: item.id, content, sentAt: at.toISOString(), numberId: receiving.numberId,
    }));
    followUps.push(...mediaFollowUp(receiving, conversationId, item));
  }
  return followUps;
}

function mediaFollowUp({ tenantId, numberId, phoneNumberId }: Receiving, conversationId: string, item: AppMessage): FollowUp[] {
  const media = extractInboundMedia(item as Parameters<typeof extractInboundMedia>[0]);
  if (!media) return [];
  return [async () => {
    const identity = await resolveSendIdentity(tenantId, numberId);
    if (identity?.phoneNumberId !== phoneNumberId) return;
    const stored = await downloadWhatsAppMedia({ mediaId: media.mediaId, phoneNumberId, tenantId, accessToken: identity.accessToken });
    await prisma.message.updateMany({
      where: { metaMessageId: item.id, mediaUrl: null, conversation: { tenantId } },
      // Meta first sends a placeholder, then the file under the same message id.
      data: { mediaUrl: stored.mediaUrl, mediaType: media.kind === "sticker" ? "image" : media.kind, content: contentOf(item) ?? "" },
    });
    emitToConversation(tenantId, conversationId, "conversation:updated", { conversationId });
  }];
}

/** Runs after Meta has its answer. One file at a time; a failed one leaves the text in place. */
export async function runBusinessAppFollowUps(followUps: FollowUp[]) {
  for (const run of followUps) {
    await run().catch(() => console.warn("[business-app] follow-up failed"));
  }
}

export async function assertNotOnBusinessApp(tenantId: string, where: { id: string } | { phoneNumberId: string }) {
  if (await prisma.wabaNumber.findFirst({ where: { ...where, tenantId, onBusinessApp: true, appDisconnectedAt: null }, select: { id: true } })) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This number is managed in the WhatsApp Business app. To disconnect it, open the app and go to Settings, Account, Business Platform.");
  }
}
