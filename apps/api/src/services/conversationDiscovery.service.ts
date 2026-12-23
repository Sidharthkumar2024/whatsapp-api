import { prismaRead, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import type { RequestWithAuth } from "../middleware/auth";
import { conversationScopeConditions } from "./conversationAccess";
import { currentCallActor, whatsAppCallingEnabled } from "./whatsappCalling.service";
import { assertChannelAvailable } from "./channelAvailability.service";

export const BOT_DISCOVERY_CONVERSATION_LIMIT = 5_000;
export const inboxDiscoveryQuerySchema = z.object({
  search: z.string().trim().min(1).max(80).refine(value => !/[\u0000-\u001f\u007f]/.test(value), "Search contains an unsupported character.").optional(), // eslint-disable-line no-control-regex -- control characters are matched on purpose
  callsOnly: z.literal("true").optional(),
  missedCallsOnly: z.literal("true").optional(),
  fromAdsOnly: z.literal("true").optional(),
  botActiveOnly: z.literal("true").optional(),
  botStatus: z.enum(["active", "running", "waiting", "paused", "timed_pause", "paused_until_resumed"]).optional(),
});
export type InboxDiscoveryQuery = z.infer<typeof inboxDiscoveryQuerySchema>;

type DiscoveryDb = Pick<typeof prismaRead, "conversation" | "flowRun">;

/** No provider read, signalling or microphone permission is needed for history. */
export async function canUseCallHistoryFilters(actor: RequestWithAuth): Promise<boolean> {
  if (!whatsAppCallingEnabled()) return false;
  try { await assertChannelAvailable("WHATSAPP", actor.tenantId!); await currentCallActor(actor); return true; } catch { return false; }
}

export function conversationSearchCondition(search: string, maskedPhone: boolean): Prisma.ConversationWhereInput {
  const phoneLike = /^[+\d\s().-]+$/.test(search);
  if (maskedPhone && phoneLike) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role hides phone numbers. Search by contact name or message text instead.");
  }
  const phone = phoneLike ? search.replace(/\D/g, "") : search;
  return { OR: [
    { contact: { name: { contains: search, mode: "insensitive" } } },
    ...(!maskedPhone && phone ? [{ contact: { phoneNumber: { contains: phone, mode: "insensitive" as const } } }] : []),
    { messages: { some: { hiddenInInbox: false, content: { contains: search, mode: "insensitive" } } } },
  ] };
}

/** Extra predicates can only narrow the existing tenant/number/chat boundary. */
export async function conversationActivityConditions(actor: RequestWithAuth, query: InboxDiscoveryQuery): Promise<Prisma.ConversationWhereInput[]> {
  const conditions: Prisma.ConversationWhereInput[] = [];
  if (query.search) conditions.push(conversationSearchCondition(query.search, Boolean(actor.customRole?.maskPhone)));
  if (query.fromAdsOnly) conditions.push({ channel: "WHATSAPP", OR: [{ adSourceId: { not: null } }, { ctwaClid: { not: null } }] });
  if (query.botStatus === "paused" || query.botStatus === "timed_pause" || query.botStatus === "paused_until_resumed") {
    const now = new Date();
    conditions.push({ chatbotPaused: true,
      ...(query.botStatus === "timed_pause" ? { chatbotPausedUntil: { gt: now } }
        : query.botStatus === "paused_until_resumed" ? { chatbotPausedUntil: null }
          : { OR: [{ chatbotPausedUntil: null }, { chatbotPausedUntil: { gt: now } }] }),
    });
  }
  if (query.callsOnly || query.missedCallsOnly) {
    if (!whatsAppCallingEnabled()) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Call history filters are unavailable for this workspace.");
    await assertChannelAvailable("WHATSAPP", actor.tenantId!);
    const fresh = await currentCallActor(actor);
    const numberIds = fresh.customRole?.numberIds ?? [];
    conditions.push(...conversationScopeConditions(fresh.userRole, fresh.userId, fresh.customRole), {
      channel: "WHATSAPP",
      whatsAppCallSessions: { some: {
        tenantId: actor.tenantId!,
        ...(query.missedCallsOnly ? { status: "MISSED" } : {}),
        wabaNumber: { is: { tenantId: actor.tenantId!, status: "ACTIVE", ...(numberIds.length ? { id: { in: numberIds } } : {}) } },
      } },
    });
  }
  return conditions;
}

/** FlowRun intentionally has no FK to Conversation; do not change delete semantics. */
export async function withActiveVisualFlowFilter(where: Prisma.ConversationWhereInput, tenantId: string, db: DiscoveryDb = prismaRead, status: "active" | "running" | "waiting" = "active"): Promise<Prisma.ConversationWhereInput> {
  const conditions = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  const unpaused: Prisma.ConversationWhereInput = { OR: [{ chatbotPaused: false }, { chatbotPausedUntil: { lte: new Date() } }] };
  const eligibleWhere = { ...where, AND: [...conditions, unpaused] };
  const eligible = await db.conversation.findMany({
    where: eligibleWhere, select: { id: true, channel: true },
    orderBy: { id: "asc" }, take: BOT_DISCOVERY_CONVERSATION_LIMIT + 1,
  });
  if (eligible.length > BOT_DISCOVERY_CONVERSATION_LIMIT) {
    throw new ApiError("FILTER_TOO_BROAD", 422, "Bot active has too many eligible chats. Narrow the search, WhatsApp number or assignment, or clear this filter.");
  }
  if (!eligible.length) return { ...eligibleWhere, id: { in: [] } };
  // Channel groups remain bounded by the eligible conversation set.
  const runs = await db.flowRun.groupBy({
    by: ["conversationId", "channel"],
    where: { tenantId, conversationId: { in: eligible.map(row => row.id) }, status: { in: status === "running" ? ["RUNNING"] : status === "waiting" ? ["WAITING"] : ["RUNNING", "WAITING"] } },
  });
  const channels = new Map(eligible.map(row => [row.id, row.channel]));
  const ids = [...new Set(runs.flatMap(run => run.conversationId && channels.get(run.conversationId) === run.channel ? [run.conversationId] : []))];
  return { ...eligibleWhere, AND: [...conditions, unpaused, { id: { in: ids } }] };
}
