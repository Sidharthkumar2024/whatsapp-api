import { prisma } from "@nexaflow/db";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";

// =====================================================================
// Instagram outbound DM (T-042 follow-up). Delivers an agent's inbox reply
// back to the Instagram user via the Graph messaging API, so an INSTAGRAM
// conversation is bidirectional in the unified inbox. Kept as a small,
// dependency-light module (prisma + fetch + tokenCrypto) so it can be
// imported from the send path without pulling heavy chains. Errors are
// returned, never thrown — the reply is already persisted for the inbox.
// =====================================================================

const META_GRAPH_BASE =
  process.env.META_GRAPH_BASE_URL ?? "https://graph.facebook.com/v20.0";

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
): Promise<IgSendResult> {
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
    return { ok: false, error: `Instagram ${res.status}: ${body.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: `Instagram request failed: ${(err as Error).message}` };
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
async function resolveInstagramToken(tenantId: string): Promise<string | null> {
  const account = await prisma.instagramAccount.findUnique({
    where: { tenantId },
    select: { accessToken: true, connected: true },
  });
  if (!account?.connected || !account.accessToken) return null;
  return decryptTokenIfNeeded(account.accessToken);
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
): Promise<IgSendResult> {
  if (!recipientId) return { ok: false, error: "No Instagram recipient id." };
  const token = await resolveInstagramToken(tenantId);
  if (!token) return { ok: false, error: "Instagram is not connected." };
  return postToGraph(token, buildIgMessagePayload(recipientId, text));
}

/** Deliver an image attachment to an Instagram DM. Never throws. */
export async function sendInstagramMediaReply(
  tenantId: string,
  recipientId: string,
  url: string,
): Promise<IgSendResult> {
  if (!recipientId) return { ok: false, error: "No Instagram recipient id." };
  const token = await resolveInstagramToken(tenantId);
  if (!token) return { ok: false, error: "Instagram is not connected." };
  return postToGraph(token, buildIgAttachmentPayload(recipientId, url));
}
