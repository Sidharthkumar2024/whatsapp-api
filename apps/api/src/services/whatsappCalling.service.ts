import { isWhatsAppUserId } from "../lib/whatsappUserId";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma, type WhatsAppCallSession, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
import { customRoleRules } from "../middleware/auth";
import { conversationAssignmentScope, canSeeConversation } from "./conversationAccess";
import { decryptToken, decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { resolveNumberCredentials } from "./wabaNumber.service";
import { emitWhatsAppCallRefresh } from "../lib/realtime";
import { logAudit } from "./audit.service";
import { memberCallingFlags, queueUnattendedCall } from "./whatsappCallingPolicy.service";
import { z } from "zod";

export const CALL_RING_SECONDS = 60;
const SDP_LIMIT = 64 * 1024;
export const OUTGOING_CALL_SECONDS = 90;
/** Held until Meta returns the real call ID, or its first webhook brings it. */
export const PENDING_CALL_ID = "pending:";
export const LIVE_CALL_STATUSES = ["DIALING", "RINGING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING", "CONNECTED", "ENDING"];
const LIVE = LIVE_CALL_STATUSES;
const SETUP = ["DIALING", "RINGING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING"];
const TERMINAL = ["ENDED", "MISSED", "REJECTED", "FAILED"];
function terminalStatus(call: Pick<WhatsAppCallSession,"status" | "connectedAt" | "endReason"> | null, providerFailed = false): string {
  if (call && TERMINAL.includes(call.status)) return call.status;
  if (call?.endReason === "customer_declined" || call?.endReason === "operator_declined" || call?.endReason === "policy_unavailable") return "REJECTED";
  if (providerFailed) return "FAILED";
  return call?.connectedAt ? "ENDED" : "MISSED";
}
export const whatsAppCallingEnabled = () => process.env.WHATSAPP_CALLING_ENABLED === "true";
export type CallActor = Pick<RequestWithAuth, "tenantId" | "userId" | "userRole" | "customRole" | "actorUserId" | "impersonating">;
export const failure = (status: number, message: string) => new ApiError(status === 404 ? ErrorCodes.NOT_FOUND : status === 409 ? ErrorCodes.CONFLICT : status === 400 || status === 502 ? ErrorCodes.BAD_REQUEST : ErrorCodes.FORBIDDEN, status, message);
export const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Fail closed even in development: call offers must never use the text webhook's dev bypass. */
export function validCallingSignature(raw: Buffer | undefined, signature: string | undefined, secret: string | undefined): boolean {
  if (!raw?.length || !secret || secret.startsWith("your_") || secret.endsWith("_placeholder") || !/^sha256=[a-f0-9]{64}$/.test(signature ?? "")) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  return timingSafeEqual(Buffer.from(signature!), Buffer.from(expected));
}

export function assertCallActor(actor: CallActor) {
  if (actor.actorUserId || actor.impersonating) throw failure(403, "Support sessions cannot receive or control calls.");
  if (!actor.tenantId || !actor.userId || !actor.userRole) throw failure(403, "Workspace access required.");
  if (![UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD, UserRole.AGENT].includes(actor.userRole)) throw failure(403, "Your role does not allow answering WhatsApp calls.");
  const required = [Permissions.WHATSAPP_CALL_ANSWER, Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY];
  if (required.some(p => !RolePermissions[actor.userRole!]?.includes(p) || (actor.customRole && !actor.customRole.permissions.includes(p)))) {
    throw failure(403, "Your role does not allow answering WhatsApp calls.");
  }
}

/** Re-read the member on every call operation; the general auth cache must not delay call/phone revocation. */
export async function currentCallActor(actor: CallActor): Promise<CallActor> {
  assertCallActor(actor);
  const user = await prisma.user.findFirst({ where: { id: actor.userId!, tenantId: actor.tenantId!, status: "ACTIVE", tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] } },
    select: { id: true, role: true, tenantId: true, assignedTeamId: true, customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true, maskPhone: true, allowExport: true, signReplies: true, sessionHours: true } } } });
  if (!user || user.role !== actor.userRole) throw failure(403, "Call access is no longer active. Refresh your session.");
  const current: CallActor = { tenantId: user.tenantId!, userId: user.id, userRole: user.role as UserRole,
    customRole: customRoleRules(user.role, user.tenantId, user.customRole, user.assignedTeamId) };
  assertCallActor(current);
  return current;
}
export function numberScope(actor: CallActor): Prisma.WabaNumberWhereInput {
  const ids = actor.customRole?.numberIds ?? [];
  return { tenantId: actor.tenantId!, status: "ACTIVE", ...(ids.length ? { id: { in: ids } } : {}) };
}
function visibleScope(actor: CallActor): Prisma.WhatsAppCallSessionWhereInput {
  const admin = actor.userRole === UserRole.BUSINESS_ADMIN;
  const conversation = { tenantId: actor.tenantId!, channel: "WHATSAPP" as const,
    ...conversationAssignmentScope(actor.userRole, actor.userId, actor.customRole) };
  return { tenantId: actor.tenantId!, wabaNumber: { is: numberScope(actor) },
    ...(admin ? { OR: [{ conversation: { is: conversation } }, { conversationId: null }] } : { conversation: { is: conversation } }) };
}
async function visibleCall(actor: CallActor, id: string) {
  actor = await currentCallActor(actor);
  const call = await prisma.whatsAppCallSession.findFirst({ where: { ...visibleScope(actor), id } });
  if (!call) throw failure(404, "Call is not available in your workspace or assigned chats.");
  return call;
}
function summary(call: WhatsAppCallSession, actor: CallActor) {
  return { id: call.id, direction: call.direction, numberId: call.wabaNumberId, conversationId: call.conversationId,
    caller: actor.customRole?.maskPhone ? "WhatsApp caller" : call.callerName || call.callerPhone || "WhatsApp caller",
    status: call.status, claimedByMe: call.claimedById === actor.userId, createdAt: call.createdAt,
    connectedAt: call.connectedAt, endedAt: call.endedAt, durationSeconds: call.durationSeconds,
    expiresAt: call.sdpExpiresAt, endReason: call.endReason };
}

/** Realtime contains only a refresh hint, never identity/SDP. Support sockets have no call room. */
async function callViewerActors(call: WhatsAppCallSession) {
  const number = await prisma.wabaNumber.findFirst({ where: { id: call.wabaNumberId ?? "", tenantId: call.tenantId, phoneNumberId: call.phoneNumberId, wabaId: call.wabaId, status: "ACTIVE", tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] } }, select: { isPrimary: true } });
  if (!number) return [];
  const conversation = call.conversationId ? await prisma.conversation.findFirst({ where: { id: call.conversationId, tenantId: call.tenantId, channel: "WHATSAPP" }, select: { agentId: true, teamId: true, wabaNumberId: true } }) : null;
  const users = await prisma.user.findMany({ where: { tenantId: call.tenantId, status: "ACTIVE", role: { in: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] } },
    select: { id: true, role: true, tenantId: true, assignedTeamId: true, agentWorkforceConfig: true, customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true, maskPhone: true, allowExport: true, signReplies: true, sessionHours: true } } } });
  return users.flatMap(user => {
    const actor: CallActor = { tenantId: user.tenantId!, userId: user.id, userRole: user.role as UserRole, customRole: customRoleRules(user.role, user.tenantId, user.customRole, user.assignedTeamId) };
    try { assertCallActor(actor); } catch { return []; }
    if (!conversation && user.role !== "BUSINESS_ADMIN") return [];
    if (conversation && !canSeeConversation({ id: user.id, role: user.role, access: actor.customRole ?? null }, conversation, number.isPrimary ? call.wabaNumberId : null)) return [];
    if (!conversation && actor.customRole?.numberIds?.length && !(actor.customRole.numberIds ?? []).includes(call.wabaNumberId ?? "")) return [];
    return [{ actor, userId: user.id, teamId: user.assignedTeamId, workforce: user.agentWorkforceConfig }];
  });
}
async function notify(call: WhatsAppCallSession): Promise<void> {
  for (const member of await callViewerActors(call)) emitWhatsAppCallRefresh(call.tenantId, member.userId);
}
export async function refreshCallViewers(call: WhatsAppCallSession) {
  // Persistence is already committed. Polling is the fallback when realtime is unavailable.
  await notify(call).catch(() => undefined);
}

export async function listWhatsAppCalls(actor: CallActor) {
  actor = await currentCallActor(actor);
  let calls = await prisma.whatsAppCallSession.findMany({ where: visibleScope(actor), orderBy: { createdAt: "desc" }, take: 50 });
  const ongoing = await prisma.whatsAppCallSession.findMany({ where: { ...visibleScope(actor), claimedById: actor.userId!, status: { in: LIVE } }, orderBy: { createdAt: "desc" }, take: 10 });
  calls = [...new Map([...calls, ...ongoing].map(call => [call.id, call])).values()];
  const numbers = await prisma.wabaNumber.findMany({ where: numberScope(actor), select: { id: true, label: true, displayPhoneNumber: true } });
  const preferences = await prisma.whatsAppCallRingPreference.findMany({ where: { tenantId: actor.tenantId!, userId: actor.userId!, wabaNumberId: { in: numbers.map(number => number.id) } } });
  const flags = await memberCallingFlags(actor, calls);
  return { historyLimit: 50, ongoingLimit: 10, calls: calls.map(call => ({ ...summary(call, actor), ...flags.get(call.id) })), numbers: numbers.map(n => ({ id: n.id, ringEnabled: preferences.find(pref => pref.wabaNumberId === n.id)?.ringEnabled ?? true, label: n.label || "WhatsApp number", phone: actor.customRole?.maskPhone ? undefined : n.displayPhoneNumber })) };
}

const queryInteger = (minimum: number, maximum: number, fallback: number) => z.preprocess(
  value => typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : value,
  z.number().int().min(minimum).max(maximum).default(fallback),
);

/** ISO boundaries are inclusive from / exclusive to; clients include the selected end date. */
export const whatsAppCallHistoryQuerySchema = z.object({
  numberId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/).optional(),
  status: z.enum(["ANSWERED", "MISSED", "DECLINED", "FAILED"]).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: queryInteger(1, 10_000, 1),
  pageSize: queryInteger(1, 100, 25),
}).strict().refine(value => !value.from || !value.to || Date.parse(value.from) < Date.parse(value.to), {
  message: "The end of the date range must be after its start.", path: ["to"],
});

/** Read-only history, separately paginated so the live ringing list keeps its existing contract. */
export async function listWhatsAppCallHistory(actor: CallActor, rawQuery: unknown) {
  const query = whatsAppCallHistoryQuerySchema.parse(rawQuery);
  actor = await currentCallActor(actor);
  const numbers = await prisma.wabaNumber.findMany({
    where: numberScope(actor),
    select: { id: true, label: true, displayPhoneNumber: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (query.numberId && !numbers.some(number => number.id === query.numberId)) {
    throw failure(404, "This WhatsApp number is outside your current calling access.");
  }
  const status: Prisma.WhatsAppCallSessionWhereInput = query.status === "ANSWERED"
    ? { connectedAt: { not: null }, status: { in: ["CONNECTED", "ENDED"] } }
    : query.status ? { status: query.status === "DECLINED" ? "REJECTED" : query.status } : {};
  const where: Prisma.WhatsAppCallSessionWhereInput = {
    AND: [visibleScope(actor), status, {
      ...(query.numberId ? { wabaNumberId: query.numberId } : {}),
      ...(query.from || query.to ? { createdAt: {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lt: new Date(query.to) } : {}),
      } } : {}),
    }],
  };
  // Select only history fields: encrypted SDP, claim hashes and provider credentials
  // must never enter this read model, even if the schema gains more private fields.
  const [calls, total] = await Promise.all([
    prisma.whatsAppCallSession.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize, take: query.pageSize,
      select: {
        id: true, direction: true, wabaNumberId: true, conversationId: true, callerName: true, callerPhone: true,
        status: true, createdAt: true, connectedAt: true, endedAt: true, durationSeconds: true, endReason: true,
        claimedBy: { select: { id: true, name: true, tenantId: true } },
      },
    }),
    prisma.whatsAppCallSession.count({ where }),
  ]);
  const numberViews = numbers.map(number => ({
    id: number.id, label: number.label || "WhatsApp number",
    ...(actor.customRole?.maskPhone ? {} : { phone: number.displayPhoneNumber }),
  }));
  return {
    calls: calls.map(call => ({
      id: call.id, direction: call.direction, numberId: call.wabaNumberId, conversationId: call.conversationId,
      caller: actor.customRole?.maskPhone ? "WhatsApp caller" : call.callerName || call.callerPhone || "WhatsApp caller",
      status: call.status, createdAt: call.createdAt, connectedAt: call.connectedAt, endedAt: call.endedAt,
      durationSeconds: call.durationSeconds, endReason: call.endReason,
      agent: call.claimedBy && call.claimedBy.tenantId === actor.tenantId ? { id: call.claimedBy.id, name: call.claimedBy.name } : null,
      number: numberViews.find(number => number.id === call.wabaNumberId) ?? null,
    })),
    numbers: numberViews, page: query.page, pageSize: query.pageSize, total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}
export async function readWhatsAppCall(actor: CallActor, id: string) { actor = await currentCallActor(actor); return summary(await visibleCall(actor, id), actor); }

type CallEvent = { id: string; event: "connect" | "terminate"; timestamp: string; from?: string; from_user_id?: string; from_parent_user_id?: string; to?: string; to_user_id?: string; direction?: string; status?: string | string[]; start_time?: string | number; duration?: number; biz_opaque_callback_data?: string; session?: { sdp_type?: string; sdp?: string } };
type CallStatusEvent = { type?: string; id?: string; timestamp?: string; status?: string; recipient_id?: string; recipient_user_id?: string; biz_opaque_callback_data?: string };
type CallValue = { messaging_product?: string; metadata?: { phone_number_id?: string }; contacts?: Array<{ wa_id?: string; user_id?: string; profile?: { name?: string } }>; calls?: CallEvent[]; statuses?: CallStatusEvent[] };
export function parseCallEvent(input: unknown): CallEvent | null {
  if (!input || typeof input !== "object") return null;
  const value = input as CallEvent;
  if (typeof value.id !== "string" || value.id.length > 256 || !value.id || !["connect", "terminate"].includes(value.event) || (typeof value.timestamp !== "string" || !/^\d{9,13}$/.test(value.timestamp))) return null;
  if (!Number.isFinite(Number(value.timestamp)) || (value.direction && !["USER_INITIATED", "BUSINESS_INITIATED"].includes(value.direction))) return null;
  if (value.event === "connect" && (value.session?.sdp_type !== (value.direction === "BUSINESS_INITIATED" ? "answer" : "offer") || !validSdp(value.session.sdp))) return null;
  return value;
}
export function validSdp(sdp: unknown): sdp is string {
  return typeof sdp === "string" && Buffer.byteLength(sdp) <= SDP_LIMIT && sdp.startsWith("v=0") && /(?:\r?\n)m=audio /.test(sdp) && !/(?:\r?\n)m=(video|application) /.test(sdp);
}

/**
 * A webhook for our own call can arrive before Meta's reply to the start
 * request is stored. Match it to the waiting row by our callback reference,
 * else by the customer on this exact number, and save the real call ID once.
 */
async function bindOutgoingCall(wabaId: string, phoneNumberId: string, providerCallId: string, hint: { reference?: string; phone?: string; userId?: string }) {
  const phone = typeof hint.phone === "string" && /^\+?\d{7,15}$/.test(hint.phone) ? hint.phone.replace(/^\+/, "") : null;
  const userId = isWhatsAppUserId(hint.userId) ? hint.userId : null;
  const who = typeof hint.reference === "string" && hint.reference ? [{ id: hint.reference }]
    : [...(phone ? [{ callerPhone: phone }] : []), ...(userId ? [{ callerIdentity: userId }] : [])];
  if (!who.length) return null;
  const waiting = await prisma.whatsAppCallSession.findFirst({ where: { direction: "OUTBOUND", phoneNumberId, wabaId, providerCallId: { startsWith: PENDING_CALL_ID },
    status: { in: ["DIALING", "ENDING"] }, OR: who }, orderBy: { createdAt: "desc" } });
  if (!waiting) return null;
  await prisma.whatsAppCallSession.updateMany({ where: { id: waiting.id, providerCallId: waiting.providerCallId }, data: { providerCallId } });
  return prisma.whatsAppCallSession.findUnique({ where: { providerCallId } });
}

/** RINGING / ACCEPTED / REJECTED for a call we started. Only ACCEPTED makes it connected. */
async function applyOutgoingStatus(wabaId: string, phoneNumberId: string, event: CallStatusEvent, now: Date) {
  if (event?.type !== "call" || typeof event.id !== "string" || !event.id || event.id.length > 256) return null;
  if (typeof event.timestamp !== "string" || !/^\d{9,13}$/.test(event.timestamp)) return null;
  const eventAt = new Date(Number(event.timestamp) * 1000);
  if (!Number.isFinite(eventAt.getTime()) || eventAt.getTime() > now.getTime() + 60_000) return null;
  const call = await prisma.whatsAppCallSession.findUnique({ where: { providerCallId: event.id } })
    ?? await bindOutgoingCall(wabaId, phoneNumberId, event.id, { reference: event.biz_opaque_callback_data, phone: event.recipient_id, userId: event.recipient_user_id });
  if (!call || call.direction !== "OUTBOUND" || call.phoneNumberId !== phoneNumberId || call.wabaId !== wabaId) return null;
  if (event.status === "ACCEPTED") await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, status: "DIALING" }, data: { status: "CONNECTED", connectedAt: eventAt, heartbeatAt: now, providerEventAt: eventAt } });
  else if (event.status === "REJECTED") await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, status: "DIALING" }, data: { endReason: "customer_declined" } });
  else return null;
  return prisma.whatsAppCallSession.findUnique({ where: { id: call.id } });
}

/** Called only after signature verification, awaited BEFORE webhook ACK. No provider/network work. */
export async function ingestWhatsAppCalls(wabaId: string, rawValue: unknown, now = new Date()): Promise<WhatsAppCallSession[]> {
  if (!whatsAppCallingEnabled()) return [];
  const value = rawValue as CallValue;
  const phoneNumberId = value?.metadata?.phone_number_id;
  if (value?.messaging_product !== "whatsapp" || typeof phoneNumberId !== "string") return [];
  const events = Array.isArray(value.calls) ? value.calls : [], statuses = Array.isArray(value.statuses) ? value.statuses : [];
  if ((!events.length && !statuses.length) || events.length > 100 || statuses.length > 100) return [];
  const number = await prisma.wabaNumber.findFirst({ where: { phoneNumberId, wabaId }, include: { tenant: { select: { status: true, parentTenant: { select: { status: true } } } } } });
  const available = number?.status === "ACTIVE" && number.tenant.status === "ACTIVE" && (!number.tenant.parentTenant || number.tenant.parentTenant.status === "ACTIVE");
  const changed: WhatsAppCallSession[] = [];
  for (const status of statuses) {
    const call = await applyOutgoingStatus(wabaId, phoneNumberId, status, now);
    if (call) changed.push(call);
  }
  for (const input of events) {
    const event = parseCallEvent(input);
    if (!event) continue;
    const eventAt = new Date(Number(event.timestamp) * 1000);
    if (!Number.isFinite(eventAt.getTime()) || eventAt.getTime() > now.getTime() + 60_000) continue;
    const outgoing = event.direction === "BUSINESS_INITIATED";
    let current = await prisma.whatsAppCallSession.findUnique({ where: { providerCallId: event.id } });
    if (!current && outgoing) current = await bindOutgoingCall(wabaId, phoneNumberId, event.id, { reference: event.biz_opaque_callback_data, phone: event.to, userId: event.to_user_id });
    if (current && (current.phoneNumberId !== phoneNumberId || current.wabaId !== wabaId)) continue;
    if (event.event === "terminate") {
      // A known session retains its original signed resource binding after disable/removal.
      // A call started somewhere else on this number is not ours to record.
      if (!current && (!available || outgoing)) continue;
      const providerFailed = [event.status].flat().some(status => typeof status === "string" && status.toLowerCase() === "failed");
      // Meta sends start_time only when the customer picked up; it covers a lost ACCEPTED update.
      const startedAt = Number(event.start_time) > 0 ? new Date(Number(event.start_time) * 1000) : null;
      const pickedUp = outgoing && current && !current.connectedAt && startedAt && Number.isFinite(startedAt.getTime()) ? startedAt : null;
      const tenantId = current?.tenantId ?? number!.tenantId;
      const data = { status: pickedUp && current && !TERMINAL.includes(current.status) ? "ENDED" : terminalStatus(current, providerFailed), endedAt: eventAt, providerEventAt: eventAt, ...(pickedUp ? { connectedAt: pickedUp } : {}),
        endReason: current && current.endReason === "customer_declined" ? "customer_declined" : current && TERMINAL.includes(current.status) && current.endReason !== "termination_unconfirmed" ? current.endReason : "provider_terminated", durationSeconds: typeof event.duration === "number" && Number.isSafeInteger(event.duration) && event.duration >= 0 ? event.duration : current?.durationSeconds ?? null,
        offerEncrypted: null, answerEncrypted: null, claimTokenHash: null };
      // A tombstone prevents a late connect from resurrecting an already ended call.
      await prisma.whatsAppCallSession.upsert({ where: { providerCallId: event.id },
        create: { tenantId, wabaNumberId: current ? current.wabaNumberId : number?.id, phoneNumberId, wabaId, providerCallId: event.id, sdpExpiresAt: now, ...data }, update: {} });
      await prisma.whatsAppCallSession.updateMany({ where: { providerCallId: event.id, tenantId, phoneNumberId, wabaId, providerEventAt: { lte: eventAt } }, data });
      const call = await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { providerCallId: event.id } });
      changed.push(call); continue;
    }
    if (outgoing) {
      // Meta's SDP answer lets the agent's browser open its audio while the customer's phone rings.
      if (!current || current.direction !== "OUTBOUND") continue;
      await prisma.whatsAppCallSession.updateMany({ where: { id: current.id, status: "DIALING", answerEncrypted: null }, data: { answerEncrypted: encryptToken(event.session!.sdp!), providerEventAt: eventAt } });
      const call = await prisma.whatsAppCallSession.findUnique({ where: { id: current.id } });
      if (call) changed.push(call);
      continue;
    }
    if (current || !available || !number || eventAt.getTime() + CALL_RING_SECONDS * 1000 <= now.getTime()) continue;
    const phone = typeof event.from === "string" && /^\+?\d{7,15}$/.test(event.from) ? event.from.replace(/^\+/, "") : null;
    const userId = isWhatsAppUserId(event.from_user_id) ? event.from_user_id : null;
    const conversation = phone || userId ? await prisma.conversation.findFirst({ where: { tenantId: number.tenantId, channel: "WHATSAPP", isActive: true,
      OR: [{ wabaNumberId: number.id }, ...(number.isPrimary ? [{ wabaNumberId: null }] : [])],
      contact: { tenantId: number.tenantId, ...(phone ? { phoneNumber: { in: [phone, `+${phone}`] } } : { whatsappUserId: userId }) } }, orderBy: { lastMessageAt: "desc" }, select: { id: true } }) : null;
    const contact = (Array.isArray(value.contacts) ? value.contacts : [])?.find(c => (phone && c.wa_id === phone) || (event.from_user_id && c.user_id === event.from_user_id));
    const name = contact?.profile?.name;
    // createMany skipDuplicates keeps concurrent retry/connect workers from overwriting a terminal event.
    await prisma.whatsAppCallSession.createMany({ data: [{ tenantId: number.tenantId, wabaNumberId: number.id, phoneNumberId, wabaId, providerCallId: event.id,
      conversationId: conversation?.id, callerPhone: phone, callerIdentity: typeof event.from_user_id === "string" ? event.from_user_id.slice(0, 256) : null,
      callerName: typeof name === "string" ? name.slice(0, 128) : null, providerEventAt: eventAt,
      offerEncrypted: encryptToken(event.session!.sdp!), sdpExpiresAt: new Date(eventAt.getTime() + CALL_RING_SECONDS * 1000) }], skipDuplicates: true });
    const call = await prisma.whatsAppCallSession.findUnique({ where: { providerCallId: event.id } });
    if (call) changed.push(call);
  }
  return changed;
}

async function assertAnswerPolicy(actor: CallActor, call: WhatsAppCallSession) {
  actor = await currentCallActor(actor);
  const flags = await memberCallingFlags(actor, [call]);
  if (!flags.get(call.id)?.answerAvailable) throw failure(403, "Current calling hours, routing or member availability do not permit answering.");
}
export async function claimWhatsAppCall(actor: CallActor, id: string) {
  const call = await visibleCall(actor, id);
  await assertAnswerPolicy(actor, call);
  await currentReceivingNumber(call);
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const result = await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, tenantId: actor.tenantId!, status: "RINGING", claimedById: null, sdpExpiresAt: { gt: now }, offerEncrypted: { not: null } },
    data: { status: "CLAIMED", claimedById: actor.userId!, claimTokenHash: hash(token), heartbeatAt: now } });
  if (!result.count) throw failure(409, "This call has already been answered or is no longer ringing.");
  await logAudit({ tenantId: actor.tenantId!, userId: actor.userId!, action: "ANSWER", resource: "WhatsAppCallSession", resourceId: id });
  void refreshCallViewers({ ...call, status: "CLAIMED", claimedById: actor.userId! });
  return { claimToken: token, offer: { type: "offer" as const, sdp: decryptToken(call.offerEncrypted!) } };
}
export async function ownedCall(actor: CallActor, id: string, token: string) {
  const call = await visibleCall(actor, id);
  const digest = hash(token);
  if (call.claimedById !== actor.userId || !call.claimTokenHash || !timingSafeEqual(Buffer.from(call.claimTokenHash), Buffer.from(digest))) throw failure(403, "This browser did not claim the call.");
  return call;
}

export async function currentReceivingNumber(call: WhatsAppCallSession) {
  const number = await prisma.wabaNumber.findFirst({ where: { id: call.wabaNumberId ?? "", tenantId: call.tenantId, status: "ACTIVE", phoneNumberId: call.phoneNumberId, wabaId: call.wabaId,
    tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] } }, select: { id: true } });
  if (!number) throw failure(409, "The receiving WhatsApp number is no longer available.");
  return number;
}
async function providerAction(call: WhatsAppCallSession, action: "pre_accept" | "accept" | "reject" | "terminate", sdp?: string) {
  if (action === "pre_accept" || action === "accept") {
    const { assertChannelAvailable } = await import("./channelAvailability.service");
    await assertChannelAvailable("WHATSAPP", call.tenantId);
  }
  if (call.providerCallId.startsWith(PENDING_CALL_ID)) throw failure(409, "Meta has not returned this call yet.");
  if (!call.wabaNumberId) throw failure(409, "The receiving WhatsApp number is no longer available.");
  let accessToken: string | null = null;
  if (action === "terminate") {
    // Cleanup may stop an existing call after suspension/disable, but cannot use a rebound
    // number or silently borrow credentials from a different primary account.
    const number = await prisma.wabaNumber.findFirst({ where: { id: call.wabaNumberId, tenantId: call.tenantId, phoneNumberId: call.phoneNumberId, wabaId: call.wabaId },
      select: { accessToken: true, isPrimary: true, tenant: { select: { wabaPhoneNumber: true, wabaId: true, wabaAccessToken: true } } } });
    if (number && !number.isPrimary && number.accessToken) accessToken = decryptTokenIfNeeded(number.accessToken);
    else if (number?.tenant.wabaId === call.wabaId && (!number.isPrimary || number.tenant.wabaPhoneNumber === call.phoneNumberId) && number.tenant.wabaAccessToken) accessToken = decryptTokenIfNeeded(number.tenant.wabaAccessToken);
  } else {
    const current = await currentReceivingNumber(call);
    const credentials = await resolveNumberCredentials(call.tenantId, current.id);
    if (credentials?.phoneNumberId === call.phoneNumberId && credentials.status === "ACTIVE") accessToken = credentials.accessToken;
  }
  if (!accessToken) throw failure(409, "Call credentials are no longer available.");
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(call.phoneNumberId)}/calls`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(8_000),
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", call_id: call.providerCallId, action,
      ...(sdp ? { session: { sdp_type: "answer", sdp } } : {}) }) });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success !== true) throw failure(502, "Meta did not confirm the call action.");
}

export async function preAcceptWhatsAppCall(actor: CallActor, id: string, token: string, answer: string) {
  const call = await ownedCall(actor, id, token);
  await assertAnswerPolicy(actor, call);
  if (!validSdp(answer)) throw failure(400, "An audio-only SDP answer is required.");
  const now = new Date();
  const reserved = await prisma.whatsAppCallSession.updateMany({ where: { id, tenantId: actor.tenantId!, status: "CLAIMED", claimTokenHash: hash(token), sdpExpiresAt: { gt: now } },
    data: { status: "PRE_ACCEPTING", answerEncrypted: encryptToken(answer), operationAt: now, heartbeatAt: now } });
  if (!reserved.count) throw failure(409, "Call setup expired or has already started.");
  try {
    await providerAction(call, "pre_accept", answer);
    const updated = await prisma.whatsAppCallSession.updateMany({ where: { id, status: "PRE_ACCEPTING" }, data: { status: "PRE_ACCEPTED", heartbeatAt: new Date() } });
    if (!updated.count) throw failure(409, "The caller ended the call during setup.");
    return { status: "PRE_ACCEPTED" as const };
  } catch (error) { await endAfterFailure(id); throw error; }
}
export async function acceptWhatsAppCall(actor: CallActor, id: string, token: string) {
  const call = await ownedCall(actor, id, token);
  await assertAnswerPolicy(actor, call);
  if (!call.answerEncrypted) throw failure(409, "No pre-accepted answer is available.");
  const reserved = await prisma.whatsAppCallSession.updateMany({ where: { id, tenantId: actor.tenantId!, status: "PRE_ACCEPTED", claimTokenHash: hash(token), sdpExpiresAt: { gt: new Date() } }, data: { status: "ACCEPTING", operationAt: new Date() } });
  if (!reserved.count) throw failure(409, "Call setup expired or has already started.");
  try {
    await providerAction(call, "accept", decryptToken(call.answerEncrypted));
    const connectedAt = new Date();
    const updated = await prisma.whatsAppCallSession.updateMany({ where: { id, status: "ACCEPTING" }, data: { status: "CONNECTED", connectedAt, heartbeatAt: connectedAt, offerEncrypted: null, answerEncrypted: null } });
    if (!updated.count) throw failure(409, "The caller ended the call during setup.");
    await logAudit({ tenantId: actor.tenantId!, userId: actor.userId!, action: "ANSWER", resource: "WhatsAppCallSession", resourceId: id, newValues: { status: "CONNECTED", providerConfirmed: true } });
    void refreshCallViewers({ ...call, status: "CONNECTED", connectedAt });
    return { status: "CONNECTED" as const };
  } catch (error) { await endAfterFailure(id); throw error; }
}
async function endAfterFailure(id: string) {
  await prisma.whatsAppCallSession.updateMany({ where: { id, status: { in: LIVE.filter(status => status !== "ENDING") }, endedAt: null }, data: { status: "ENDING", endRequestedAt: new Date(), endReason: "setup_unconfirmed", offerEncrypted: null, answerEncrypted: null, operationAt: null } });
}
export async function heartbeatWhatsAppCall(actor: CallActor, id: string, token: string) {
  await ownedCall(actor, id, token);
  const result = await prisma.whatsAppCallSession.updateMany({ where: { id, claimTokenHash: hash(token), status: { in: ["DIALING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING", "CONNECTED"] } }, data: { heartbeatAt: new Date() } });
  if (!result.count) throw failure(409, "Call is no longer active.");
  return { active: true };
}
export async function endWhatsAppCall(actor: CallActor, id: string, token?: string) {
  const call = token ? await ownedCall(actor, id, token) : await visibleCall(actor, id);
  const pending = token ? { claimedById: actor.userId!, claimTokenHash: hash(token), status: { in: LIVE } } : { status: "RINGING", claimedById: null };
  if (TERMINAL.includes(call.status)) return { ended: call.endReason !== "termination_unconfirmed" };
  if (call.status === "ENDING") return { ended: false };
  const reserved = await prisma.whatsAppCallSession.updateMany({ where: { id, tenantId: actor.tenantId!, ...pending }, data: { status: "ENDING", endRequestedAt: new Date(), endReason: token ? "operator_hangup" : "operator_declined", offerEncrypted: null, answerEncrypted: null, operationAt: new Date() } });
  if (!reserved.count) throw failure(409, "The call has already changed.");
  try {
    await providerAction(call, token ? "terminate" : "reject");
    await prisma.whatsAppCallSession.updateMany({ where: { id, status: "ENDING" }, data: { status: token ? terminalStatus(call) : "REJECTED", endedAt: new Date(), claimTokenHash: null } });
    await logAudit({ tenantId: actor.tenantId!, userId: actor.userId!, action: "UPDATE", resource: "WhatsAppCallSession", resourceId: id, newValues: { action: token ? "terminate" : "reject", providerConfirmed: true } });
    void refreshCallViewers({ ...call, status: "ENDING" });
    return { ended: true };
  } catch { // A timeout is ambiguous. Never make this call answerable again.
    await prisma.whatsAppCallSession.updateMany({ where: { id, status: "ENDING" }, data: { operationAt: null } });
    await logAudit({ tenantId: actor.tenantId!, userId: actor.userId!, action: "UPDATE", resource: "WhatsAppCallSession", resourceId: id, newValues: { action: token ? "terminate" : "reject", providerConfirmed: false } });
    return { ended: false };
  }
}

/** Durable DB cleanup: no Redis job or fire-and-forget ACK dependency. CAS supports multiple workers. */
export async function pruneWhatsAppCallState(now = new Date()) {
  await prisma.whatsAppCallSession.updateMany({ where: { sdpExpiresAt: { lte: now }, OR: [{ offerEncrypted: { not: null } }, { answerEncrypted: { not: null } }] }, data: { offerEncrypted: null, answerEncrypted: null } });
  await prisma.whatsAppCallSession.updateMany({ where: { status: { in: SETUP }, sdpExpiresAt: { lte: now } }, data: { status: "ENDING", endRequestedAt: now, endReason: "answer_timeout", operationAt: null } });
  await prisma.whatsAppCallSession.updateMany({ where: { status: "CONNECTED", heartbeatAt: { lt: new Date(now.getTime() - 45_000) } }, data: { status: "ENDING", endRequestedAt: now, endReason: "browser_disconnected", operationAt: null } });
  await prisma.whatsAppCallSession.updateMany({ where: { status: "ENDING", endRequestedAt: { lt: new Date(now.getTime() - 300_000) } }, data: { status: "FAILED", endReason: "termination_unconfirmed", endedAt: now, claimTokenHash: null, offerEncrypted: null, answerEncrypted: null } });
}

async function cleanUpProviderCalls(now = new Date()) {
  if (whatsAppCallingEnabled()) {
    const ringing = await prisma.whatsAppCallSession.findMany({ where: { status: "RINGING", sdpExpiresAt: { gt: now } }, take: 20, orderBy: { createdAt: "asc" } });
    for (const call of ringing) await queueUnattendedCall(call, () => callViewerActors(call), now).catch(() => undefined);
  }
  const calls = await prisma.whatsAppCallSession.findMany({ where: { status: "ENDING", OR: [{ operationAt: null }, { operationAt: { lt: new Date(now.getTime() - 15_000) } }] }, take: 50, orderBy: { createdAt: "asc" } });
  for (const call of calls) {
    const reserved = await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, status: "ENDING", operationAt: call.operationAt }, data: { operationAt: now } });
    if (!reserved.count) continue;
    try {
      await providerAction(call, call.endReason === "policy_unavailable" && !call.operationAt ? "reject" : "terminate");
      await prisma.whatsAppCallSession.updateMany({ where: { id: call.id, status: "ENDING" }, data: { status: terminalStatus(call), endedAt: now, claimTokenHash: null } });
      await refreshCallViewers(call);
    } catch { /* Remain non-answerable; retry from durable state on the next sweep. */ }
  }
}
export async function sweepWhatsAppCalls(now = new Date()) {
  await pruneWhatsAppCallState(now);
  await cleanUpProviderCalls(now);
}
let timer: ReturnType<typeof setInterval> | undefined;
export function startWhatsAppCallWorker() {
  if (timer) return;
  let pruning = false, cleaning = false;
  timer = setInterval(() => {
    if (pruning) return;
    pruning = true;
    // Database expiry keeps its own cadence while slow/ambiguous provider calls are retried.
    void pruneWhatsAppCallState().then(() => {
      if (cleaning) return;
      cleaning = true;
      void cleanUpProviderCalls().catch(() => console.warn("[whatsapp:calls] cleanup retry required")).finally(() => { cleaning = false; });
    }).catch(() => console.warn("[whatsapp:calls] expiry retry required")).finally(() => { pruning = false; });
  }, 5_000);
  timer.unref();
}
export function stopWhatsAppCallWorker() { if (timer) clearInterval(timer); timer = undefined; }
