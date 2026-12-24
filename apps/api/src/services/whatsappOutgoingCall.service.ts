// ============================================================================
// Calls a team member starts on WhatsApp (ADR-138).
//
// Meta connects such a call only after the customer allows calls, so the flow
// is: check permission, ask for it in the chat if needed, then send the
// browser's audio offer to Meta. The row is saved first with a placeholder
// call ID, so a webhook that beats Meta's reply still finds its call.
// ============================================================================

import { randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { decryptToken } from "../lib/tokenCrypto";
import { whatsAppUserIdOf } from "../lib/whatsappUserId";
import { logAudit } from "./audit.service";
import { conversationAssignmentScope } from "./conversationAccess";
import { assertChannelAvailable } from "./channelAvailability.service";
import { sendConversationInteractive } from "./conversationSend.service";
import { resolveNumberCredentials } from "./wabaNumber.service";
import {
  LIVE_CALL_STATUSES, OUTGOING_CALL_SECONDS, PENDING_CALL_ID, currentCallActor, currentReceivingNumber,
  failure, hash, numberScope, ownedCall, refreshCallViewers, validSdp, type CallActor,
} from "./whatsappCalling.service";

export interface CallPermissionView { canCall: boolean; canAsk: boolean; allowed: boolean; expiresAt: string | null; message: string }

/** The chat, its number and Meta credentials, re-checked against the member's current access. */
async function callTarget(rawActor: CallActor, conversationId: string) {
  const actor = await currentCallActor(rawActor);
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId: actor.tenantId!, channel: "WHATSAPP", ...conversationAssignmentScope(actor.userRole as UserRole, actor.userId, actor.customRole) },
    select: { id: true, wabaNumberId: true, contact: { select: { name: true, phoneNumber: true, whatsappUserId: true, optedOut: true, whatsappBlockedAt: true } } },
  });
  if (!conversation) throw failure(404, "This chat is not available in your workspace or assigned chats.");
  const { contact } = conversation;
  if (contact.optedOut) throw failure(400, "This customer has opted out, so you cannot call them.");
  if (contact.whatsappBlockedAt) throw failure(400, "This customer is blocked. Unblock them before calling.");
  const number = await prisma.wabaNumber.findFirst({
    where: { AND: [numberScope(actor), conversation.wabaNumberId ? { id: conversation.wabaNumberId } : { isPrimary: true }] },
    select: { id: true, tenantId: true, phoneNumberId: true, wabaId: true },
  });
  if (!number?.wabaId) throw failure(409, "The WhatsApp number for this chat is not connected or is outside your access.");
  await assertChannelAvailable("WHATSAPP", actor.tenantId!);
  const credentials = await resolveNumberCredentials(actor.tenantId!, number.id);
  if (credentials?.phoneNumberId !== number.phoneNumberId || credentials.status !== "ACTIVE" || !credentials.accessToken) {
    throw failure(409, "Reconnect this WhatsApp number before calling.");
  }
  const phone = /^\+?\d{7,15}$/.test(contact.phoneNumber) ? contact.phoneNumber.replace(/^\+/, "") : null;
  const userId = phone ? null : whatsAppUserIdOf(contact.phoneNumber) ?? whatsAppUserIdOf(contact.whatsappUserId);
  if (!phone && !userId) throw failure(400, "This chat has no WhatsApp number to call.");
  return { actor, conversation, number: { ...number, wabaId: number.wabaId }, accessToken: credentials.accessToken, phone, userId };
}

type MetaPermission = { permission?: { status?: string; expiration?: number | string; expiration_time?: number | string }; actions?: Array<{ action_name?: string; can_perform_action?: boolean }> };

/** Pure: Meta's answer in plain terms. Anything unclear means "cannot call". */
export function readCallPermission(input: unknown): CallPermissionView {
  const body = (input && typeof input === "object" ? input : {}) as MetaPermission;
  const can = (name: string) => Array.isArray(body.actions) && body.actions.some(action => action?.action_name === name && action.can_perform_action === true);
  const status = body.permission?.status;
  const allowed = status === "temporary" || status === "permanent";
  const until = Number(body.permission?.expiration ?? body.permission?.expiration_time);
  const canCall = can("start_call"), canAsk = !canCall && can("send_call_permission_request");
  const message = canCall ? "This customer can be called now."
    : allowed ? "Meta’s call limit for this customer is reached. Try again later."
      : canAsk ? "Ask this customer to allow WhatsApp calls first."
        : "This customer has not allowed calls, and Meta does not let you ask again yet.";
  return { canCall, canAsk, allowed, expiresAt: status === "temporary" && until > 0 ? new Date(until * 1000).toISOString() : null, message };
}

async function fetchPermission(target: Awaited<ReturnType<typeof callTarget>>): Promise<CallPermissionView> {
  const query = new URLSearchParams(target.phone ? { user_wa_id: target.phone } : { recipient: target.userId! });
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(target.number.phoneNumberId)}/call_permissions?${query}`, {
    headers: { Authorization: `Bearer ${target.accessToken}` }, redirect: "error", signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!response?.ok) throw failure(502, "Meta could not check calling for this customer. Make sure calling is turned on for this number.");
  return readCallPermission(await response.json().catch(() => null));
}

export async function getCallPermission(actor: CallActor, conversationId: string) {
  return fetchPermission(await callTarget(actor, conversationId));
}

/** Sends Meta's "allow calls" message through the normal reply path: window, limits and billing apply. */
export async function askCallPermission(actor: CallActor, conversationId: string) {
  const target = await callTarget(actor, conversationId);
  const permission = await fetchPermission(target);
  if (!permission.canAsk) throw failure(409, permission.message);
  await sendConversationInteractive({
    tenantId: target.actor.tenantId!, conversationId, actorUserId: target.actor.userId, isHumanInboxReply: true,
    message: { kind: "call_permission", body: "We would like to call you on WhatsApp about this chat. Is that okay?" },
  });
  await logAudit({ tenantId: target.actor.tenantId!, userId: target.actor.userId!, action: "CREATE", resource: "WhatsAppCallPermissionRequest", resourceId: conversationId });
  return { asked: true };
}

/** Meta's codes in plain words; its own text stays out of the response. */
function refusal(code: unknown): string {
  if (code === 138006) return "This customer has not allowed calls yet. Ask for permission first.";
  if (code === 138037) return "This number reached Meta’s call limit for today. Try again later.";
  return "Meta did not start the call. Make sure calling is turned on for this number.";
}

export async function startWhatsAppCall(rawActor: CallActor, conversationId: string, offer: string) {
  if (!validSdp(offer)) throw failure(400, "An audio-only SDP offer is required.");
  const target = await callTarget(rawActor, conversationId);
  const { actor, number, conversation } = target;
  const token = randomBytes(32).toString("base64url"), now = new Date();
  const call = await prisma.$transaction(async tx => {
    // One lock per member and one per chat, always in this order: two tabs or two people cannot double-dial.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wa-call-user:${actor.userId}`}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wa-call-chat:${conversationId}`}))`;
    const busy = await tx.whatsAppCallSession.findFirst({
      where: { tenantId: actor.tenantId!, status: { in: LIVE_CALL_STATUSES }, OR: [{ claimedById: actor.userId! }, { conversationId }] },
      select: { claimedById: true },
    });
    if (busy) throw failure(409, busy.claimedById === actor.userId ? "Finish your current call first." : "A call with this customer is already in progress.");
    return tx.whatsAppCallSession.create({ data: {
      tenantId: actor.tenantId!, direction: "OUTBOUND", status: "DIALING", wabaNumberId: number.id, phoneNumberId: number.phoneNumberId, wabaId: number.wabaId,
      providerCallId: PENDING_CALL_ID + randomUUID(), conversationId, callerPhone: target.phone, callerIdentity: target.userId, callerName: conversation.contact.name?.slice(0, 128),
      claimedById: actor.userId!, claimTokenHash: hash(token), heartbeatAt: now,
      providerEventAt: new Date(0), // No Meta event yet, so Meta's first one always counts even if the clocks differ.
      sdpExpiresAt: new Date(now.getTime() + OUTGOING_CALL_SECONDS * 1000),
    } });
  });
  let response: Response | null = null, body: { calls?: Array<{ id?: unknown }>; error?: { code?: unknown } } | null = null;
  try {
    await currentReceivingNumber(call);
    response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(number.phoneNumberId)}/calls`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${target.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...(target.phone ? { to: target.phone } : { recipient: target.userId }), action: "connect",
        session: { sdp_type: "offer", sdp: offer }, biz_opaque_callback_data: call.id }),
    });
    body = await response.json().catch(() => null);
  } catch { /* Unknown outcome: handled below as "may have started". */ }
  const providerCallId = body?.calls?.[0]?.id;
  if (response?.ok && typeof providerCallId === "string" && providerCallId && providerCallId.length <= 256) {
    // No match means the first webhook already saved this ID.
    await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, providerCallId: call.providerCallId }, data: { providerCallId } });
    await logAudit({ tenantId: actor.tenantId!, userId: actor.userId!, action: "CREATE", resource: "WhatsAppCallSession", resourceId: call.id, newValues: { direction: "OUTBOUND" } });
    void refreshCallViewers(call);
    return { id: call.id, claimToken: token };
  }
  const refused = Boolean(response && response.status >= 400 && response.status < 500);
  await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, status: "DIALING" }, data: refused
    ? { status: "FAILED", endReason: "start_refused", endedAt: new Date(), claimTokenHash: null }
    // The call may be ringing. A later webhook brings its ID and the sweep then hangs it up.
    : { status: "ENDING", endReason: "setup_unconfirmed", endRequestedAt: new Date(), operationAt: null } });
  await logAudit({ tenantId: actor.tenantId!, userId: actor.userId!, action: "CREATE", resource: "WhatsAppCallSession", resourceId: call.id, newValues: { direction: "OUTBOUND", started: false } });
  void refreshCallViewers(call);
  throw failure(refused ? 400 : 502, refused ? refusal(body?.error?.code) : "Meta did not confirm the call. Wait a moment before trying again.");
}

/** The calling browser asks for progress; Meta's audio answer goes only to the tab that dialled. */
export async function readOutgoingCall(actor: CallActor, id: string, token: string) {
  const call = await ownedCall(actor, id, token);
  if (call.direction !== "OUTBOUND") throw failure(404, "This is not an outgoing call.");
  return { status: call.status, endReason: call.endReason, answer: call.answerEncrypted ? { type: "answer" as const, sdp: decryptToken(call.answerEncrypted) } : null };
}
