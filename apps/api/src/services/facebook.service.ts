import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  prisma,
  SocialPlatform,
  SocialAccountStatus,
  ConversationChannel,
} from "@nexaflow/db";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertChannelAvailable, isChannelAvailable } from "./channelAvailability.service";
import { signedSocialInboundAt } from "./nativeAiReplyOutbox.service";
import { META_GRAPH_BASE } from "../lib/metaGraph";

// =====================================================================
// Facebook Messenger channel (T-042 follow-up). Brings Page DMs into the
// unified inbox with ZERO new schema by reusing the existing
// SocialAccount(FACEBOOK) rows (page externalId + encrypted accessToken).
//
//   inbound : parse the Messenger webhook (entry[].messaging[]), resolve
//             the tenant by page id, funnel DMs through channelIngest as
//             channel FACEBOOK.
//   outbound: deliver an agent's reply via the Graph /me/messages API.
//
// channelIngest is lazy-imported so this module's test graph stays light
// (channelIngest pulls the realtime/routing chain, which validates env at
// import). Send errors are returned; ingestion failures propagate for retry.
// =====================================================================

// --- Inbound parsing (pure) ---------------------------------------------

export interface FbEvent {
  /** The Page that received the message (used to resolve the tenant). */
  pageId: string;
  /** The user who sent it (PSID) — the reply recipient. */
  senderId: string;
  text: string;
  providerMessageId?: string;
  unsupportedMedia?: boolean;
  inboundAt?: Date;
  inboundReplyId?: string;
  replyToProviderMessageId?: string;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
function asStr(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * Pure: extract inbound text DMs from a Messenger webhook payload. Messenger
 * delivers them under entry[].messaging[], with the Page id on entry.id /
 * recipient.id and the user PSID on sender.id. Echoes (message.is_echo) are
 * skipped so our own outbound sends don't loop back into the inbox.
 */
export function parseFacebookWebhook(body: unknown): FbEvent[] {
  const out: FbEvent[] = [];
  const entries = asObj(body).entry;
  if (!Array.isArray(entries)) return out;
  for (const raw of entries) {
    const entry = asObj(raw);
    const pageId = asStr(entry.id);
    const messaging = entry.messaging;
    if (!Array.isArray(messaging)) continue;
    for (const mRaw of messaging) {
      const m = asObj(mRaw);
      const message = asObj(m.message);
      if (message.is_echo === true || message.is_self === true || message.is_deleted === true) continue;
      const senderId = asStr(asObj(m.sender).id);
      const recipientId = asStr(asObj(m.recipient).id);
      const receiver = recipientId || pageId;
      const providerMessageId = asStr(message.mid);
      if (!providerMessageId.trim() || providerMessageId.length > 1024 || !/^[A-Za-z0-9_-]{1,128}$/.test(senderId) || !/^[A-Za-z0-9_-]{1,128}$/.test(receiver) || senderId === receiver || senderId === pageId ||
          (pageId && recipientId && pageId !== recipientId)) continue;
      const unsupportedMedia = message.is_unsupported === true || (Array.isArray(message.attachments) && message.attachments.length > 0);
      const text = asStr(message.text) || (unsupportedMedia ? "[Attachment received. Open it in Messenger to view.]" : "");
      const inboundAt = signedSocialInboundAt(m.timestamp);
      const inboundReplyId = asStr(asObj(message.quick_reply).payload).slice(0, 256);
      const replyToProviderMessageId = asStr(asObj(message.reply_to).mid).slice(0, 1024);
      if (text) out.push({ pageId: receiver, senderId, text, providerMessageId, ...(unsupportedMedia ? { unsupportedMedia: true } : {}), ...(inboundAt ? { inboundAt } : {}),
        ...(inboundReplyId ? { inboundReplyId } : {}), ...(replyToProviderMessageId ? { replyToProviderMessageId } : {}) });
    }
  }
  return out;
}

// --- Tenant resolution ---------------------------------------------------

async function resolveFacebookAccount(pageId: string) {
  if (!pageId) return null;
  const accounts = await prisma.socialAccount.findMany({
    where: {
      platform: SocialPlatform.FACEBOOK,
      externalId: pageId,
      status: SocialAccountStatus.CONNECTED,
    },
    select: { tenantId: true }, take: 2,
  });
  if (accounts.length > 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "The Messenger Page binding is ambiguous.");
  return accounts.length === 1 ? accounts[0] : null;
}

export interface FbOutcome extends FbEvent {
  status: "no_account" | "ingested" | "duplicate" | "invalid_message";
  tenantId?: string;
}

/**
 * Resolve each event's tenant by Page id and mirror the DM into the unified
 * inbox (channel FACEBOOK). Persistence failures propagate for webhook retry.
 */
export async function processFacebookEvents(events: FbEvent[]): Promise<FbOutcome[]> {
  const outcomes: FbOutcome[] = [];
  for (const ev of events) {
    if (!ev.providerMessageId || !ev.pageId || !ev.senderId || ev.pageId === ev.senderId) { outcomes.push({ ...ev, status: "invalid_message" }); continue; }
    const account = await resolveFacebookAccount(ev.pageId);
    if (!account) { outcomes.push({ ...ev, status: "no_account" }); continue; }
    const { ingestInboundChannelMessage } = await import("./channelIngest.service");
    const result = await ingestInboundChannelMessage({ tenantId: account.tenantId, channel: ConversationChannel.FACEBOOK,
      externalId: ev.senderId, receivingAccountId: ev.pageId, providerMessageId: ev.providerMessageId, text: ev.text,
      ...(ev.inboundReplyId ? { inboundReplyId: ev.inboundReplyId } : {}), ...(ev.replyToProviderMessageId ? { replyToProviderMessageId: ev.replyToProviderMessageId } : {}),
      ...(ev.inboundAt && !ev.unsupportedMedia ? { inboundAt: ev.inboundAt, nativeReplyEligible: true } : {}) });
    if (result.duplicate) { outcomes.push({ ...ev, status: "duplicate", tenantId: account.tenantId }); continue; }
    outcomes.push({ ...ev, status: "ingested", tenantId: account.tenantId });
  }
  return outcomes;
}

// --- Outbound (pure builder + adapter) ----------------------------------

export interface FbSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

export function buildFbMessagePayload(recipientId: string, text: string) {
  return { recipient: { id: recipientId }, message: { text } };
}

/** Pure: the Graph messaging payload for an image attachment. */
export function buildFbAttachmentPayload(recipientId: string, url: string) {
  return {
    recipient: { id: recipientId },
    message: {
      attachment: { type: "image", payload: { url, is_reusable: true } },
    },
  };
}

async function postToGraph(token: string, payload: object, beforeSend?: () => Promise<boolean>): Promise<FbSendResult> {
  if (!await isChannelAvailable("FACEBOOK")) return { ok: false, error: "Messenger is unavailable." };
  try {
    if (beforeSend && !await beforeSend()) return { ok: false, error: "Automatic reply was stopped before sending." };
    const res = await fetch(`${META_GRAPH_BASE}/me/messages`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await res.text().catch(() => "");
    if (res.ok) {
      let parsed: { message_id?: string } = {};
      try { parsed = body ? JSON.parse(body) as { message_id?: string } : {}; } catch { /* provider id is optional */ }
      if (typeof parsed.message_id !== "string" || !parsed.message_id || parsed.message_id.length > 1024) return { ok: false, error: "Facebook did not confirm the message id." };
      return { ok: true, messageId: parsed.message_id };
    }
    return { ok: false, error: `Facebook ${res.status}: delivery could not be confirmed.` };
  } catch {
    return { ok: false, error: "Facebook request failed. Try again." };
  }
}

export async function sendFacebookMessage(
  token: string,
  recipientId: string,
  text: string,
): Promise<FbSendResult> {
  return postToGraph(token, buildFbMessagePayload(recipientId, text));
}

/** Resolve + decrypt the tenant's connected FACEBOOK page token, or null. */
async function resolveFacebookToken(tenantId: string, receivingAccountId?: string): Promise<string | null> {
  await assertChannelAvailable("FACEBOOK", tenantId);
  if (!receivingAccountId) return null;
  const accounts = await prisma.socialAccount.findMany({
    where: { externalId: receivingAccountId, platform: SocialPlatform.FACEBOOK, status: SocialAccountStatus.CONNECTED }, select: { tenantId: true, accessToken: true }, take: 2,
  });
  if (accounts.length !== 1 || accounts[0].tenantId !== tenantId || !accounts[0].accessToken) return null;
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!tenant) return null;
  try {
    const token = decryptTokenIfNeeded(accounts[0].accessToken);
    const profile = await fetch(`${META_GRAPH_BASE}/me?fields=id`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!profile.ok || (await profile.json() as { id?: string }).id !== receivingAccountId) return null;
    const current = await prisma.socialAccount.findMany({ where: { externalId: receivingAccountId, platform: SocialPlatform.FACEBOOK, status: SocialAccountStatus.CONNECTED }, select: { tenantId: true, accessToken: true }, take: 2 });
    if (current.length !== 1 || current[0].tenantId !== tenantId || current[0].accessToken !== accounts[0].accessToken) return null;
    const stillActive = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
    return stillActive ? token : null;
  } catch { return null; }
}

/**
 * Deliver an agent text reply to a Messenger user. Never throws — a skip
 * result leaves the persisted inbox message standing.
 */
export async function sendFacebookReply(
  tenantId: string,
  recipientId: string,
  text: string,
  receivingAccountId?: string,
  beforeSend?: () => Promise<boolean>,
): Promise<FbSendResult> {
  if (!recipientId) return { ok: false, error: "No Facebook recipient id." };
  const token = await resolveFacebookToken(tenantId, receivingAccountId);
  if (!token) return { ok: false, error: "Facebook is not connected." };
  return postToGraph(token, buildFbMessagePayload(recipientId, text), beforeSend);
}

/** Deliver an image attachment to a Messenger user. Never throws. */
export async function sendFacebookMediaReply(
  tenantId: string,
  recipientId: string,
  url: string,
  receivingAccountId?: string,
  beforeSend?: () => Promise<boolean>,
): Promise<FbSendResult> {
  if (!recipientId) return { ok: false, error: "No Facebook recipient id." };
  const token = await resolveFacebookToken(tenantId, receivingAccountId);
  if (!token) return { ok: false, error: "Facebook is not connected." };
  return postToGraph(token, buildFbAttachmentPayload(recipientId, url), beforeSend);
}

export async function sendFacebookQuickReplies(tenantId: string, recipientId: string, text: string, choices: Array<{ id: string; title: string }>, receivingAccountId: string, beforeSend: () => Promise<boolean>): Promise<FbSendResult> {
  const token = await resolveFacebookToken(tenantId, receivingAccountId);
  if (!token) return { ok: false, error: "Messenger is not connected." };
  return postToGraph(token, { recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text,
    quick_replies: choices.map(choice => ({ content_type: "text", title: choice.title, payload: choice.id })) } }, beforeSend);
}
