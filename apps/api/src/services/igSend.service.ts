import { prisma } from "@nexaflow/db";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { assertChannelAvailable, isChannelAvailable } from "./channelAvailability.service";
import { META_GRAPH_BASE } from "../lib/metaGraph";

// =====================================================================
// Instagram outbound DM (T-042 follow-up). Delivers an agent's inbox reply
// back to the Instagram user via the Graph messaging API, so an INSTAGRAM
// conversation is bidirectional in the unified inbox. Kept as a small,
// dependency-light module (prisma + fetch + tokenCrypto) so it can be
// imported from the send path without pulling heavy chains. Errors are
// returned, never thrown — the reply is already persisted for the inbox.
// =====================================================================

export interface IgSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

/** Pure: the Graph messaging payload for a text DM. */
export function buildIgMessagePayload(recipientId: string, text: string) {
  return {
    recipient: { id: recipientId },
    message: { text },
  };
}

/** Pure: the Graph messaging payload for an image attachment. */
export function buildIgAttachmentPayload(recipientId: string, url: string) {
  return {
    recipient: { id: recipientId },
    message: {
      attachment: { type: "image", payload: { url, is_reusable: true } },
    },
  };
}

async function postToGraph(
  token: string,
  payload: object,
  beforeSend?: () => Promise<boolean>,
): Promise<IgSendResult> {
  if (!await isChannelAvailable("INSTAGRAM")) return { ok: false, error: "Instagram messaging is unavailable." };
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
      if (typeof parsed.message_id !== "string" || !parsed.message_id || parsed.message_id.length > 1024) return { ok: false, error: "Instagram did not confirm the message id." };
      return { ok: true, messageId: parsed.message_id };
    }
    return { ok: false, error: `Instagram ${res.status}: delivery could not be confirmed.` };
  } catch {
    return { ok: false, error: "Instagram request failed. Try again." };
  }
}

/** POST a text DM to the Graph API using the page/IG access token. */
export async function sendInstagramDm(
  token: string,
  recipientId: string,
  text: string,
): Promise<IgSendResult> {
  return postToGraph(token, buildIgMessagePayload(recipientId, text));
}

/** Resolve + decrypt the tenant's connected IG token, or null. */
async function resolveInstagramToken(tenantId: string, receivingAccountId?: string): Promise<string | null> {
  await assertChannelAvailable("INSTAGRAM", tenantId);
  if (!receivingAccountId) return null;
  const accounts = await prisma.instagramAccount.findMany({
    where: { igUserId: receivingAccountId, connected: true }, select: { tenantId: true, accessToken: true }, take: 2,
  });
  if (accounts.length !== 1 || accounts[0].tenantId !== tenantId || !accounts[0].accessToken) return null;
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!tenant) return null;
  try {
    const token = decryptTokenIfNeeded(accounts[0].accessToken);
    const profile = await fetch(`${META_GRAPH_BASE}/me?fields=id,instagram_business_account`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!profile.ok) return null;
    const identity = await profile.json() as { id?: string; instagram_business_account?: { id?: string } };
    if (identity.id !== receivingAccountId && identity.instagram_business_account?.id !== receivingAccountId) return null;
    const current = await prisma.instagramAccount.findMany({ where: { igUserId: receivingAccountId, connected: true }, select: { tenantId: true, accessToken: true }, take: 2 });
    if (current.length !== 1 || current[0].tenantId !== tenantId || current[0].accessToken !== accounts[0].accessToken) return null;
    const stillActive = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
    return stillActive ? token : null;
  } catch { return null; }
}

/**
 * Resolve the tenant's connected Instagram account + token and deliver the
 * DM. Returns a skip result (never throws) when IG isn't configured so the
 * caller's persisted inbox message still stands.
 */
export async function sendInstagramReply(
  tenantId: string,
  recipientId: string,
  text: string,
  receivingAccountId?: string,
  beforeSend?: () => Promise<boolean>,
): Promise<IgSendResult> {
  if (!recipientId) return { ok: false, error: "No Instagram recipient id." };
  const token = await resolveInstagramToken(tenantId, receivingAccountId);
  if (!token) return { ok: false, error: "Instagram is not connected." };
  return postToGraph(token, buildIgMessagePayload(recipientId, text), beforeSend);
}

/** Deliver an image attachment to an Instagram DM. Never throws. */
export async function sendInstagramMediaReply(
  tenantId: string,
  recipientId: string,
  url: string,
  receivingAccountId?: string,
  beforeSend?: () => Promise<boolean>,
): Promise<IgSendResult> {
  if (!recipientId) return { ok: false, error: "No Instagram recipient id." };
  const token = await resolveInstagramToken(tenantId, receivingAccountId);
  if (!token) return { ok: false, error: "Instagram is not connected." };
  return postToGraph(token, buildIgAttachmentPayload(recipientId, url), beforeSend);
}

export async function sendInstagramQuickReplies(tenantId: string, recipientId: string, text: string, choices: Array<{ id: string; title: string }>, receivingAccountId: string, beforeSend: () => Promise<boolean>): Promise<IgSendResult> {
  const token = await resolveInstagramToken(tenantId, receivingAccountId);
  if (!token) return { ok: false, error: "Instagram is not connected." };
  return postToGraph(token, { recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text,
    quick_replies: choices.map(choice => ({ content_type: "text", title: choice.title, payload: choice.id })) } }, beforeSend);
}
