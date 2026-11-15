import {
  prisma,
  SocialPlatform,
  SocialAccountStatus,
  ConversationChannel,
} from "@nexaflow/db";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";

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
// import). Send errors are returned, never thrown.
// =====================================================================

const META_GRAPH_BASE =
  process.env.META_GRAPH_BASE_URL ?? "https://graph.facebook.com/v20.0";

// --- Inbound parsing (pure) ---------------------------------------------

export interface FbEvent {
  /** The Page that received the message (used to resolve the tenant). */
  pageId: string;
  /** The user who sent it (PSID) — the reply recipient. */
  senderId: string;
  text: string;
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
      if (message.is_echo === true) continue;
      const text = asStr(message.text);
      const senderId = asStr(asObj(m.sender).id);
      const recipientId = asStr(asObj(m.recipient).id);
      if (text && senderId) {
        out.push({ pageId: recipientId || pageId, senderId, text });
      }
    }
  }
  return out;
}

// --- Tenant resolution ---------------------------------------------------

async function resolveFacebookAccount(pageId: string) {
  if (!pageId) return null;
  return prisma.socialAccount.findFirst({
    where: {
      platform: SocialPlatform.FACEBOOK,
      externalId: pageId,
      status: SocialAccountStatus.CONNECTED,
    },
    select: { tenantId: true, accessToken: true },
  });
}

export interface FbOutcome extends FbEvent {
  status: "no_account" | "ingested";
  tenantId?: string;
}

/**
 * Resolve each event's tenant by Page id and mirror the DM into the unified
 * inbox (channel FACEBOOK). Never throws; returns per-event outcomes.
 */
export async function processFacebookEvents(events: FbEvent[]): Promise<FbOutcome[]> {
  const outcomes: FbOutcome[] = [];
  for (const ev of events) {
    const account = await resolveFacebookAccount(ev.pageId);
    if (!account) {
      outcomes.push({ ...ev, status: "no_account" });
      continue;
    }
    // Lazy import keeps this module's test graph light.
    void import("./channelIngest.service")
      .then((m) =>
        m.ingestInboundChannelMessage({
          tenantId: account.tenantId,
          channel: ConversationChannel.FACEBOOK,
          externalId: ev.senderId,
          text: ev.text,
        }),
      )
      .catch(() => undefined);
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

async function postToGraph(token: string, payload: object): Promise<FbSendResult> {
  try {
    const res = await fetch(`${META_GRAPH_BASE}/me/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const body = await res.text().catch(() => "");
    if (res.ok) {
      let parsed: { message_id?: string } = {};
      try { parsed = body ? JSON.parse(body) as { message_id?: string } : {}; } catch { /* provider id is optional */ }
      return { ok: true, messageId: parsed.message_id };
    }
    return { ok: false, error: `Facebook ${res.status}: ${body.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: `Facebook request failed: ${(err as Error).message}` };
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
async function resolveFacebookToken(tenantId: string): Promise<string | null> {
  const account = await prisma.socialAccount.findFirst({
    where: {
      tenantId,
      platform: SocialPlatform.FACEBOOK,
      status: SocialAccountStatus.CONNECTED,
    },
    select: { accessToken: true },
  });
  if (!account?.accessToken) return null;
  return decryptTokenIfNeeded(account.accessToken);
}

/**
 * Deliver an agent text reply to a Messenger user. Never throws — a skip
 * result leaves the persisted inbox message standing.
 */
export async function sendFacebookReply(
  tenantId: string,
  recipientId: string,
  text: string,
): Promise<FbSendResult> {
  if (!recipientId) return { ok: false, error: "No Facebook recipient id." };
  const token = await resolveFacebookToken(tenantId);
  if (!token) return { ok: false, error: "Facebook is not connected." };
  return postToGraph(token, buildFbMessagePayload(recipientId, text));
}

/** Deliver an image attachment to a Messenger user. Never throws. */
export async function sendFacebookMediaReply(
  tenantId: string,
  recipientId: string,
  url: string,
): Promise<FbSendResult> {
  if (!recipientId) return { ok: false, error: "No Facebook recipient id." };
  const token = await resolveFacebookToken(tenantId);
  if (!token) return { ok: false, error: "Facebook is not connected." };
  return postToGraph(token, buildFbAttachmentPayload(recipientId, url));
}
