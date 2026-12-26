import { fillListedSocialContactNames } from "../services/socialContactName.service";
import { queryBoolean } from "../lib/queryBoolean";
import { getRedis } from "../lib/redis";
import { sendWhatsAppReadReceipt } from "../services/whatsappReadReceipt.service";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, prismaRead, type Prisma } from "@nexaflow/db";
import {
  ApiError,
  ErrorCodes,
  Permissions,
  UserRole,
} from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  sendConversationReply,
  sendConversationLocation,
  sendConversationReaction,
  sendConversationInteractive,
} from "../services/conversationSend.service";
import {
  INBOX_TEMPLATE_MAX_BODY_PARAMS,
  INBOX_TEMPLATE_MAX_PARAM_LENGTH,
  listInboxApprovedTemplates,
  sendInboxApprovedTemplate,
} from "../services/conversationTemplate.service";
import { sendFormMessage } from "../services/whatsappFormSend.service";
import { publishWebchatTyping } from "../services/webchatStream.service";
import {
  requestPaymentInConversation,
  refreshPaymentStatus,
} from "../services/paymentInChat.service";
import { setWhatsAppBlocked } from "../services/whatsappBlock.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { dealScope } from "../services/crmAccess.service";
import {
  summarizeConversation,
  suggestReplies,
  analyzeSentiment,
  extractStructuredData,
} from "../services/ai.service";
import { routeBestAgent } from "../services/agentRouter.service";
import { emitToConversation, emitToTenant } from "../lib/realtime";
import { emitWebhookEvent } from "../services/webhook.service";
import { conversationAssignmentScope, findChatAssignee, conversationScopeConditions, type ChatAccess } from "../services/conversationAccess";
import { setConversationChatbotPause } from "../services/chatbotPause.service";
import { signReply } from "../services/customRole.service";
import { assertChannelAvailable, assertConversationHistoryChannelAvailable, getEffectiveChannelAvailability, getConversationHistoryChannelAvailability, SUPPORTED_INBOX_CHANNELS } from "../services/channelAvailability.service";
import { canUseCallHistoryFilters, conversationActivityConditions, inboxDiscoveryQuerySchema, withActiveVisualFlowFilter } from "../services/conversationDiscovery.service";

const router = Router();

// ADR-086: a chat whose only messages are campaign messages sent with
// "show in inbox" off stays out of the inbox (empty chats still show).
const onlyHiddenCampaignMessages: Prisma.ConversationWhereInput = {
  NOT: { AND: [{ messages: { some: {} } }, { messages: { every: { hiddenInInbox: true } } }] },
};
router.use(requireAuth, requireTenantScope);

// Apply the inbox assignment boundary to every direct conversation route,
// including notes, AI actions and sends that delegate to another service.
router.param("id", async (req: RequestWithAuth, _res, next, conversationId) => {
  // Agents and any custom role that limits chats (ADR-073/087).
  try {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        tenantId: req.tenantId!,
        ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
      },
      select: { id: true, channel: true },
    });
    if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
    // Platform oversight/cleanup retains saved history; customer direct URLs
    // cannot reopen an administratively disabled channel.
    if (req.userRole !== UserRole.SUPER_ADMIN || !["GET", "DELETE"].includes(req.method)) {
      if (req.method === "GET") await assertConversationHistoryChannelAvailable(conversation.channel, req.tenantId!);
      else await assertChannelAvailable(conversation.channel, req.tenantId);
    }
    next();
  } catch (error) {
    next(error);
  }
});

const inboxNumberId = z.string().trim().min(1).max(40);
const THREAD_PAGE_SIZE = 200;
const messageOrder: Prisma.MessageOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
const messageReply = { replyTo: { select: { id: true, content: true, direction: true, mediaType: true } } };
const messageCursor = z.object({
  createdAt: z.string().datetime(),
  id: z.string().min(1).max(64),
});

function messagePage<T extends { id: string; createdAt: Date }>(rows: T[], size: number) {
  const messages = rows.slice(0, size).reverse();
  const first = messages[0];
  return {
    messages,
    olderMessagesCursor: rows.length > size && first
      ? Buffer.from(JSON.stringify({ id: first.id, createdAt: first.createdAt })).toString("base64url")
      : null,
  };
}

function readMessageCursor(value: unknown) {
  const encoded = z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/).safeParse(value);
  if (encoded.success) {
    try {
      return messageCursor.parse(JSON.parse(Buffer.from(encoded.data, "base64url").toString("utf8")));
    } catch {
      // Match the same client error for every invalid cursor.
    }
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid message history cursor.");
}

const listSchema = z.object({
  // page is retained for backwards compatibility; cursor takes precedence.
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  // Cursor-based pagination (T-102). Opaque base64 token returned in
  // `nextCursor` on the previous page.
  cursor: z.string().min(1).max(128).optional(),
  assignedToMe: queryBoolean().optional(),
  assignment: z.enum(["mine", "unassigned", "assigned", "all"]).optional(),
  assignedAgentId: z.string().trim().min(1).max(64).optional(),
  isActive: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
  // Open = active and not pending; Pending = waiting on the customer; Done = closed.
  status: z.enum(["open", "pending", "done"]).optional(),
  unreadOnly: z.literal("true").optional(),
  label: z.string().trim().min(1).max(40).optional(),
  slaBreached: queryBoolean().optional(),
  // Multi-number inbox (T-035): filter threads by the WABA number they
  // arrived on / reply from.
  wabaNumberId: inboxNumberId.optional(),
  includePrimaryFallback: z.literal("true").optional(),
  // Omnichannel (T-042): filter by channel (WHATSAPP/INSTAGRAM/FACEBOOK/WEBCHAT).
  channel: z.enum(["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"]).optional(),
}).extend(inboxDiscoveryQuerySchema.shape);

async function inboxNumberScope(tenantId: string, numberId: string, includePrimaryFallback: boolean) {
  if (!includePrimaryFallback) return { where: { wabaNumberId: numberId } };
  const number = await prisma.wabaNumber.findFirst({
    where: { id: numberId, tenantId }, select: { isPrimary: true },
  });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
  if (!number.isPrimary) return { where: { channel: "WHATSAPP", wabaNumberId: numberId } } as const;
  const fallback: Prisma.ConversationWhereInput = { OR: [
    { wabaNumberId: numberId },
    { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: numberId, isPrimary: true } } } },
  ] };
  return { where: { channel: "WHATSAPP" } as const, fallback };
}

interface ConversationCursor {
  lastMessageAt: string | null;
  id: string;
}

function encodeCursor(c: ConversationCursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

function decodeCursor(raw: string): ConversationCursor | null {
  try {
    const json = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as ConversationCursor;
    if (typeof parsed.id !== "string") return null;
    if (
      parsed.lastMessageAt !== null &&
      typeof parsed.lastMessageAt !== "string"
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}

/** A human answer ends the SLA breach and records the first response once. */
function answeredFields(conversation: { firstResponseSeconds: number | null; lastInboundAt: Date | null }, at: Date) {
  return {
    lastOutboundAt: at,
    slaBreachedAt: null,
    ...(conversation.firstResponseSeconds === null && conversation.lastInboundAt
      ? { firstResponseSeconds: Math.max(0, Math.round((at.getTime() - conversation.lastInboundAt.getTime()) / 1000)) }
      : {}),
  };
}

const replySchema = z
  .object({
    body: z.string().max(4096).optional().default(""),
    mediaUrl: z.string().url().max(2000).optional(),
    mediaType: z.enum(["image", "video", "audio", "document"]).optional(),
    replyToMessageId: z.string().min(1).optional(),
    includeSignature: z.boolean().optional(),
  })
  // Either text or media must be present.
  .refine((b) => b.body.trim().length > 0 || !!b.mediaUrl, {
    message: "Provide a message body or a media attachment.",
  });

const templateReplySchema = z.object({
  templateId: z.string().cuid(),
  bodyParams: z.array(z.string().max(INBOX_TEMPLATE_MAX_PARAM_LENGTH)).max(INBOX_TEMPLATE_MAX_BODY_PARAMS).optional(),
}).strict();

async function applyInboxSignature(req: RequestWithAuth, body: string, includeSignature?: boolean) {
  if ((!req.customRole?.signReplies && !includeSignature) || !body.trim()) return body;
  const author = await prisma.user.findFirst({
    where: { id: req.userId!, tenantId: req.tenantId! },
    select: { name: true },
  });
  return signReply(body, author?.name);
}

function inboxTemplateScope(req: RequestWithAuth) {
  return {
    tenantId: req.tenantId!,
    conversationId: req.params.id,
    actorUserId: req.userId!,
    actorRole: req.userRole,
    chatAccess: req.customRole,
  };
}

// Server-derived read/send split; no caller-controlled bypass of channel policy.
router.get("/channels", requirePermission(Permissions.CONVERSATION_READ), async (req: RequestWithAuth, res, next) => {
  try {
    const [history, sending] = await Promise.all([getConversationHistoryChannelAvailability(req.tenantId!), getEffectiveChannelAvailability(req.tenantId)]);
    if (req.customRole?.numberIds?.length) { history.channels.TELEGRAM = false; sending.channels.TELEGRAM = false; }
    res.json({ success: true, data: { history: history.channels, sending: sending.channels,
      discovery: { calls: Boolean(history.channels.WHATSAPP) && await canUseCallHistoryFilters(req), botActive: true } } });
  } catch (error) { next(error); }
});

router.get(
  "/:id/approved-templates",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listInboxApprovedTemplates(inboxTemplateScope(req), {
        explainUnavailable: req.query.explainUnavailable === "1",
      }) });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:id/customer-activity",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const canManageOrders = req.userRole === UserRole.BUSINESS_ADMIN;
      if (!canManageOrders && req.userRole !== UserRole.TEAM_LEAD) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Customer activity requires an account manager.");
      }
      const tenantId = req.tenantId!;
      const conversation = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId },
        select: { contactId: true },
      });
      if (!conversation) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      const where = { tenantId, contactId: conversation.contactId };
      const [orders, appointments, deals] = await Promise.all([
        canManageOrders ? prisma.order.findMany({
          where,
          take: 3,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true, status: true, total: true, currency: true },
        }) : Promise.resolve(null),
        prisma.appointment.findMany({
          where,
          take: 3,
          orderBy: [{ scheduledAt: "desc" }, { id: "desc" }],
          select: { id: true, status: true, scheduledAt: true, service: { select: { name: true } } },
        }),
        prisma.lead.findMany({
          where: { ...where, ...dealScope(req) },
          take: 3,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          select: { id: true, title: true, status: true },
        }),
      ]);
      res.json({ success: true, data: { orders, appointments, deals } });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/unread-count",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      if (!(await getConversationHistoryChannelAvailability(req.tenantId!)).channels.WHATSAPP) { res.set("Cache-Control", "private, no-store").json({ success: true, data: { count: 0 } }); return; }
      const count = await prisma.conversation.count({
        where: {
          tenantId: req.tenantId!,
          ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
          channel: "WHATSAPP",
          OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: new Date() } }],
          messages: { some: { direction: "INBOUND", readAt: null } },
        },
      });
      res.set("Cache-Control", "private, no-store").json({ success: true, data: { count } });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = listSchema.parse(req.query);
      if (q.botStatus && q.botActiveOnly) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose one bot status filter.");
      const availability = await getConversationHistoryChannelAvailability(req.tenantId!);
      if (q.channel && !availability.channels[q.channel]) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This messaging channel is unavailable.");
      let where: Prisma.ConversationWhereInput = { tenantId: req.tenantId! };
      // Access rules go into AND (below) so the assignment filter can only narrow them.
      const accessConditions = conversationScopeConditions(req.userRole, req.userId, req.customRole);
      if (req.userRole !== UserRole.AGENT) {
        if (q.assignedToMe || q.assignment === "mine") where.agentId = req.userId;
        else if (q.assignment === "unassigned") where.agentId = null;
        else if (q.assignment === "assigned") where.agentId = { not: null };
      }
      // q.assignment === "all" (or undefined) → no agent filter
      if (typeof q.isActive === "boolean") where.isActive = q.isActive;
      if (q.status === "open") { where.isActive = true; where.pendingSince = null; }
      if (q.status === "pending") { where.isActive = true; where.pendingSince = { not: null }; }
      if (q.status === "done") where.isActive = false;
      if (q.unreadOnly) where.messages = { some: { direction: "INBOUND", readAt: null } };
      if (q.label) where.labels = { has: q.label };
      if (q.channel) where.channel = q.channel;
      if (q.slaBreached === true) where.slaBreachedAt = { not: null };
      if (q.slaBreached === false) where.slaBreachedAt = null;
      // Conversations snoozed until a future time drop out of the active inbox.
      const inboxConditions: Prisma.ConversationWhereInput[] = [
        { channel: { in: SUPPORTED_INBOX_CHANNELS.filter(channel => availability.channels[channel]) } },
        { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: new Date() } }] },
        onlyHiddenCampaignMessages,
        ...accessConditions,
      ];
      if (q.assignedAgentId && req.userRole !== UserRole.AGENT) {
        inboxConditions.push({ agentId: q.assignedAgentId, agent: { tenantId: req.tenantId } });
      }
      if (q.wabaNumberId) {
        const numberScope = await inboxNumberScope(req.tenantId!, q.wabaNumberId, Boolean(q.includePrimaryFallback));
        Object.assign(where, numberScope.where);
        if (numberScope.fallback) inboxConditions.push(numberScope.fallback);
      }
      inboxConditions.push(...await conversationActivityConditions(req, q));
      where.AND = inboxConditions;
      // Every discovery predicate is applied before either pagination mode.
      // Agents retain primary reads so reassignment is not exposed by replica lag.
      const db = req.userRole === UserRole.AGENT ? prisma : prismaRead;
      const botStatus = q.botStatus ?? (q.botActiveOnly ? "active" : undefined);
      if (botStatus === "active" || botStatus === "running" || botStatus === "waiting") {
        where = await withActiveVisualFlowFilter(where, req.tenantId!, db, botStatus);
      }

      // Cursor pagination (T-102). The composite (lastMessageAt, id) cursor
      // tolerates ties when many conversations share the same millisecond
      // timestamp — keyset pagination stays correct.
      const useCursor = typeof q.cursor === "string";
      const cursor = useCursor ? decodeCursor(q.cursor!) : null;
      if (useCursor && !cursor) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Invalid pagination cursor.",
        );
      }
      if (cursor) {
        // (lastMessageAt, id) strictly less than the cursor. Schema default
        // for Conversation.lastMessageAt is now(), so the column is never
        // null in practice — but treat a null cursor defensively as "any
        // row strictly older than now()" so we can never return identical
        // rows across pages.
        const lastMessageAt = cursor.lastMessageAt
          ? new Date(cursor.lastMessageAt)
          : new Date();
        where.OR = [
          { lastMessageAt: { lt: lastMessageAt } },
          { lastMessageAt, id: { lt: cursor.id } },
        ];
      }

      // Replica lag must not let an Agent keep seeing a reassigned chat.
      const take = q.limit + 1; // fetch one extra to know if there's a next page
      const items = await db.conversation.findMany({
        where,
        ...(useCursor ? {} : { skip: (q.page - 1) * q.limit }),
        take,
        orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
        include: {
          contact: true,
          agent: { select: { id: true, name: true } },
          messages: { where: { hiddenInInbox: false }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      });

      const hasMore = items.length > q.limit;
      const page = hasMore ? items.slice(0, q.limit) : items;
      // Not awaited: the inbox refreshes itself when a name arrives (ADR-167).
      fillListedSocialContactNames(req.tenantId!, page);
      const unreadGroups = page.length
        ? await db.message.groupBy({
            by: ["conversationId"],
            where: {
              conversationId: { in: page.map((conversation) => conversation.id) },
              direction: "INBOUND",
              readAt: null,
            },
            _count: { _all: true },
          })
        : [];
      const unreadByConversation = new Map(
        unreadGroups.map((group) => [group.conversationId, group._count._all]),
      );
      const pageWithUnreadCounts = page.map((conversation) => ({
        ...conversation,
        unreadCount: unreadByConversation.get(conversation.id) ?? 0,
      }));
      const last = page[page.length - 1];
      const nextCursor =
        hasMore && last
          ? encodeCursor({
              lastMessageAt: last.lastMessageAt
                ? last.lastMessageAt.toISOString()
                : null,
              id: last.id,
            })
          : null;

      if (useCursor) {
        res.json({
          success: true,
          data: pageWithUnreadCounts,
          pagination: { limit: q.limit, nextCursor, hasMore },
        });
        return;
      }

      // Legacy offset response — kept for backwards compat. Count is
      // intentionally O(filtered rows); the cursor form skips it.
      const total = await db.conversation.count({ where });
      res.json({
        success: true,
        data: pageWithUnreadCounts,
        pagination: {
          page: q.page,
          limit: q.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / q.limit)),
          nextCursor,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// GET /conversations/counts — tab badges for the inbox (Mine / Unassigned /
// All). Agents only ever see their own conversations, so unassigned is 0 and
// all == mine for them. Declared before "/:id" so it isn't captured as an id.
router.get(
  "/counts",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const availability = await getConversationHistoryChannelAvailability(req.tenantId!);
      if (req.query.inbox === "1") {
        // "All channels" must match the list beside it; a chosen number is always WhatsApp.
        const allChannels = req.query.channels === "all" && !req.query.wabaNumberId;
        const open = SUPPORTED_INBOX_CHANNELS.filter(channel => availability.channels[channel]);
        if (allChannels ? !open.length : !availability.channels.WHATSAPP) { res.json({ success: true, data: { mine: 0, assigned: 0, unassigned: 0, all: 0, unread: 0 } }); return; }
        const query = listSchema.pick({ wabaNumberId: true }).safeParse(req.query);
        if (!query.success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid WhatsApp number.");
        const { wabaNumberId } = query.data;
        const tenantId = req.tenantId!;
        const numberScope = wabaNumberId ? await inboxNumberScope(tenantId, wabaNumberId, true) : null;
        const where: Prisma.ConversationWhereInput = {
          tenantId,
          channel: allChannels ? { in: open } : "WHATSAPP",
          ...numberScope?.where,
          AND: [
            { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: new Date() } }] },
            onlyHiddenCampaignMessages,
            ...conversationScopeConditions(req.userRole, req.userId, req.customRole),
            ...(numberScope?.fallback ? [numberScope.fallback] : []),
          ],
        };
        const [assigned, unassigned, mine, unread] = await Promise.all([
          prisma.conversation.count({ where: { ...where, agentId: { not: null } } }),
          prisma.conversation.count({ where: { ...where, agentId: null } }),
          prisma.conversation.count({ where: { ...where, agentId: req.userId! } }),
          prisma.conversation.count({ where: { ...where, messages: { some: { direction: "INBOUND", readAt: null } } } }),
        ]);
        res.set("Cache-Control", "private, no-store").json({
          success: true, data: { mine, assigned, unassigned, all: assigned + unassigned, unread },
        });
        return;
      }
      // Counts use the same access rules as the list (ADR-087).
      const scope = conversationAssignmentScope(req.userRole, req.userId, req.customRole);
      const base: Prisma.ConversationWhereInput = { tenantId: req.tenantId, ...onlyHiddenCampaignMessages, ...scope,
        channel: { in: SUPPORTED_INBOX_CHANNELS.filter(channel => availability.channels[channel]) } };
      const [mine, unassigned, all] = await Promise.all([
        prismaRead.conversation.count({ where: { ...base, agentId: req.userId } }),
        req.userRole === UserRole.AGENT
          ? Promise.resolve(0)
          : prismaRead.conversation.count({ where: { ...base, agentId: null } }),
        prismaRead.conversation.count({ where: base }),
      ]);
      res.json({ success: true, data: { mine, unassigned, all } });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const convo = await prisma.conversation.findFirst({
        where: {
          id: req.params.id,
          tenantId: req.tenantId,
          ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
        },
        include: {
          contact: true,
          agent: { select: { id: true, name: true } },
          messages: {
            where: { hiddenInInbox: false },
            orderBy: messageOrder,
            take: THREAD_PAGE_SIZE + 1,
            include: messageReply,
          },
        },
      });
      if (!convo) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      // Display the newest window in chronological order for existing clients.
      res.json({
        success: true,
        data: {
          ...convo,
          ...messagePage(convo.messages, THREAD_PAGE_SIZE),
          signatureRequired: Boolean(req.customRole?.signReplies),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id/messages",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const cursor = readMessageCursor(req.query.before);
      const createdAt = new Date(cursor.createdAt);
      const size = 50;
      const convo = await prisma.conversation.findFirst({
        where: {
          id: req.params.id,
          tenantId: req.tenantId,
          ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
        },
        select: {
          messages: {
            where: { hiddenInInbox: false, OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: cursor.id } }] },
            orderBy: messageOrder,
            take: size + 1,
            include: messageReply,
          },
        },
      });
      if (!convo) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      res.json({ success: true, data: messagePage(convo.messages, size) });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/:id/chatbot-pause",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { paused, forMinutes } = z.object({
        paused: z.boolean(),
        forMinutes: z.number().int().min(5).max(7 * 24 * 60).optional(),
      }).parse(req.body);
      const data = await setConversationChatbotPause({
        tenantId: req.tenantId!, conversationId: req.params.id, userId: req.userId!, role: req.userRole!, chatAccess: req.customRole, paused, forMinutes,
      });
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "Conversation",
        resourceId: data.id, newValues: { chatbotPaused: data.chatbotPaused, chatbotPausedUntil: data.chatbotPausedUntil }, ...extractRequestMeta(req),
      });
      emitToConversation(req.tenantId!, data.id, "conversation:updated", {
        conversationId: data.id, chatbotPaused: data.chatbotPaused, chatbotPausedUntil: data.chatbotPausedUntil,
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

// PATCH /conversations/:id/pending — "Pending": waiting on the customer.
// Cleared automatically when the customer replies.
router.patch(
  "/:id/pending",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { pending } = z.object({ pending: z.boolean() }).strict().parse(req.body);
      const updated = await prisma.conversation.updateMany({
        where: { id: req.params.id, tenantId: req.tenantId!, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) },
        data: { pendingSince: pending ? new Date() : null },
      });
      if (updated.count === 0) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "Conversation",
        resourceId: req.params.id, newValues: { pending }, ...extractRequestMeta(req),
      });
      emitToConversation(req.tenantId!, req.params.id, "conversation:updated", { conversationId: req.params.id, pending });
      res.json({ success: true, data: { id: req.params.id, pending } });
    } catch (error) {
      next(error);
    }
  },
);

router.post("/read-all", requirePermission(Permissions.CONVERSATION_READ), async (req: RequestWithAuth, res, next) => {
  try {
    const { wabaNumberId } = z.object({ wabaNumberId: inboxNumberId.optional() }).strict().parse(req.body);
    const tenantId = req.tenantId!;
    if (wabaNumberId) await assertChannelAvailable("WHATSAPP", tenantId);
    // Without a number, clear only the channels this inbox can show.
    const availability = await getConversationHistoryChannelAvailability(tenantId);
    const open = SUPPORTED_INBOX_CHANNELS.filter(channel => availability.channels[channel]);
    if (!open.length) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This messaging channel is unavailable.");
    const channelScope = wabaNumberId ? undefined : { channel: { in: open } };
    const readAt = new Date();
    const numberScope = wabaNumberId ? await inboxNumberScope(tenantId, wabaNumberId, true) : undefined;
    const inboxConditions: Prisma.ConversationWhereInput[] = [
      { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: readAt } }] },
      ...conversationScopeConditions(req.userRole, req.userId, req.customRole),
    ];
    if (numberScope?.fallback) inboxConditions.push(numberScope.fallback);

    const result = await prisma.message.updateMany({
      where: {
        direction: "INBOUND",
        readAt: null,
        createdAt: { lte: readAt },
        conversation: {
          tenantId,
          ...channelScope,
          ...numberScope?.where,
          AND: inboxConditions,
        },
      },
      data: { readAt },
    });
    if (result.count) {
      await logAudit({
        tenantId, userId: req.userId!, action: "UPDATE", resource: "ConversationReadState",
        resourceId: wabaNumberId ?? tenantId, newValues: { readAt, messageCount: result.count },
        ...extractRequestMeta(req),
      });
      emitToTenant(tenantId, "conversation:updated", {});
    }
    res.json({ success: true, data: { markedRead: result.count } });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:id/read",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const scope = {
        tenantId: req.tenantId!,
        ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
      };
      const conversation = await prisma.conversation.findFirst({
        where: { id: req.params.id, ...scope },
        select: { id: true, channel: true, wabaNumber: { select: { id: true, readReceiptsOnOpen: true } } },
      });
      if (!conversation) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }

      const readAt = new Date();
      const number = conversation.wabaNumber;
      const providerMessage = conversation.channel === "WHATSAPP" && number?.readReceiptsOnOpen
        ? await prisma.message.findFirst({
            where: { conversationId: conversation.id, direction: "INBOUND", readAt: null,
              createdAt: { lte: readAt }, metaMessageId: { not: null }, conversation: scope },
            orderBy: { createdAt: "desc" },
            select: { metaMessageId: true },
          })
        : null;
      const result = await prisma.message.updateMany({
        where: {
          conversationId: conversation.id,
          direction: "INBOUND",
          readAt: null,
          createdAt: { lte: readAt },
          conversation: scope,
        },
        data: { readAt },
      });

      if (result.count > 0) {
        if (number && providerMessage?.metaMessageId) {
          void sendWhatsAppReadReceipt({
            tenantId: req.tenantId!, numberId: number.id, providerMessageId: providerMessage.metaMessageId,
          }).catch(() => { /* Local inbox read state remains available during Meta outages. */ });
        }
        await logAudit({
          tenantId: req.tenantId!,
          userId: req.userId!,
          action: "UPDATE",
          resource: "ConversationReadState",
          resourceId: conversation.id,
          newValues: { readAt, messageCount: result.count },
          ...extractRequestMeta(req),
        });
        emitToConversation(req.tenantId!, conversation.id, "conversation:updated", {
          conversationId: conversation.id,
        });
      }

      res.json({
        success: true,
        data: { conversationId: conversation.id, markedRead: result.count },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post("/:id/unread", requirePermission(Permissions.CONVERSATION_READ), async (req: RequestWithAuth, res, next) => {
  try {
    const tenantId = req.tenantId!;
    const conversationId = req.params.id;
    const scope = {
      conversationId,
      direction: "INBOUND" as const,
      conversation: { tenantId, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) },
    };
    const message = await prisma.message.findFirst({
      where: scope,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, readAt: true },
    });
    if (!message) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "No customer message found for this conversation.");

    if (message.readAt) {
      // Recheck assignment and the observed timestamp at the write so an
      // intervening change to the read state isn't overwritten.
      const result = await prisma.message.updateMany({
        where: { ...scope, id: message.id, readAt: message.readAt },
        data: { readAt: null },
      });
      if (!result.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "This chat changed. Refresh and try again.");
      await logAudit({
        tenantId, userId: req.userId!, action: "UPDATE", resource: "ConversationReadState",
        resourceId: conversationId, newValues: { readAt: null, messageCount: 1 }, ...extractRequestMeta(req),
      });
      emitToConversation(tenantId, conversationId, "conversation:updated", { conversationId });
    }
    res.json({ success: true, data: { conversationId } });
  } catch (err) {
    next(err);
  }
});

// ----------------------------------------------------------------------------
// POST /conversations/:id/messages — send a reply via WhatsApp from inside an
// existing conversation. Mirrors /whatsapp/send-text but uses the
// conversation's contact (so the mobile app can post just `{body}`) and is
// gated by CONVERSATION_REPLY so the AGENT role can actually use it from
// their phone. The realtime + webhook emission stays consistent with the
// existing send paths.
// ----------------------------------------------------------------------------

const replyTextSchema = z.object({
  body: z.string().min(1).max(4096),
  replyToMessageId: z.string().min(1).optional(),
  includeSignature: z.boolean().optional(),
});

router.post(
  "/:id/messages",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { body, replyToMessageId, includeSignature } = replyTextSchema.parse(req.body);

      // Shared send pipeline (compliance → afford → throttle → send → debit →
      // persist). Compliance is enforced (default) on this agent-reply path.
      const { message, metaMessageId, conversation } = await sendConversationReply({
        tenantId: req.tenantId!,
        conversationId: req.params.id,
        body: await applyInboxSignature(req, body, includeSignature),
        replyToMessageId,
        actorImpersonating: req.impersonating || Boolean(req.actorUserId),
        actorAuthSessionVersion: req.authSessionVersion,
        actorPlatformSessionId: req.platformSessionId,
        actorUserId: req.userId,
        isHumanInboxReply: true,
        reason: `Conversation reply ${req.params.id}`,
      });
      await prisma.conversation.update({
        where: { id: req.params.id },
        data: { lastMessageAt: message.createdAt, isActive: true, ...answeredFields(conversation, message.createdAt) },
      });

      // Best-effort realtime broadcast so other open clients (web + future
      // socket-connected mobile) see the message appear instantly.
      try {
        emitToConversation(req.tenantId!, req.params.id, "message:sent", {
          conversationId: req.params.id,
          message,
        });
      } catch {
        // Realtime is best-effort; the message is already persisted.
      }

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Message",
        resourceId: message.id,
        newValues: { conversationId: req.params.id, metaMessageId },
        ...extractRequestMeta(req),
      });

      res.status(201).json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  },
);

// Reply permissions apply to published form choices and sends.
router.get(
  "/:id/published-forms",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.tenantId!;
      const conversation = await prisma.conversation.findFirst({
        where: {
          id: req.params.id,
          tenantId,
          channel: "WHATSAPP",
          ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
        },
        select: { id: true },
      });
      if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      const forms = await prisma.whatsAppForm.findMany({
        where: { tenantId, status: "PUBLISHED", metaFlowId: { not: null } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      res.json({ success: true, data: forms });
    } catch (err) {
      next(err);
    }
  },
);

const sendFormSchema = z.object({ formId: z.string().min(1) });

router.post(
  "/:id/send-form",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { formId } = sendFormSchema.parse(req.body);
      const { message } = await sendFormMessage({
        tenantId: req.tenantId!,
        formId,
        conversationId: req.params.id,
        actorUserId: req.userId,
        isHumanInboxReply: true,
        reason: `Conversation form send ${req.params.id}`,
      });

      try {
        emitToConversation(req.tenantId!, req.params.id, "message:sent", {
          conversationId: req.params.id,
          message,
        });
      } catch {
        // Realtime is best-effort; the message is already persisted.
      }

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Message",
        resourceId: message.id,
        newValues: { conversationId: req.params.id, formId },
        ...extractRequestMeta(req),
      });

      res.status(201).json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// Internal notes (sub-resource of conversation)
// ----------------------------------------------------------------------------

const noteSchema = z.object({ body: z.string().trim().min(1).max(2000) });

router.get(
  "/:id/notes",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const convo = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true },
      });
      if (!convo) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      const notes = await prisma.conversationNote.findMany({
        where: { conversationId: convo.id, tenantId: req.tenantId },
        orderBy: { createdAt: "desc" },
      });
      const authorIds = [
        ...new Set(notes.map((n) => n.authorId).filter((id): id is string => Boolean(id))),
      ];
      const authors = await prisma.user.findMany({
        where: { id: { in: authorIds } },
        select: { id: true, name: true },
      });
      const authorMap = new Map(authors.map((a) => [a.id, a.name]));
      res.json({
        success: true,
        data: notes.map((n) => ({
          ...n,
          // A null authorId means the note was created by the system (automation).
          authorName: n.authorId ? (authorMap.get(n.authorId) ?? "Unknown") : "Automation",
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/notes",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { body } = noteSchema.parse(req.body);
      const convo = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true },
      });
      if (!convo) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      const note = await prisma.conversationNote.create({
        data: {
          tenantId: req.tenantId!,
          conversationId: convo.id,
          authorId: req.userId!,
          body,
        },
      });
      emitToConversation(req.tenantId!, convo.id, "conversation:updated", { conversationId: convo.id, notesChanged: true });
      res.status(201).json({ success: true, data: note });
    } catch (err) {
      next(err);
    }
  },
);

// Teammates may remove their own notes. Admins and team leads may remove any.
const noteModerators: string[] = [UserRole.SUPER_ADMIN, UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD];

router.delete(
  "/:id/notes/:noteId",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const note = await prisma.conversationNote.findFirst({
        where: {
          id: req.params.noteId,
          conversationId: req.params.id,
          tenantId: req.tenantId,
        },
      });
      if (!note) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Note not found.");
      }
      if (note.authorId !== req.userId && !noteModerators.includes(req.userRole ?? "")) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only the person who wrote this note, or an admin, can delete it.");
      }
      await prisma.conversationNote.deleteMany({ where: { id: note.id, tenantId: req.tenantId! } });
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "ConversationNote", resourceId: note.id,
        oldValues: { conversationId: note.conversationId, authorId: note.authorId }, ...extractRequestMeta(req),
      });
      emitToConversation(req.tenantId!, note.conversationId, "conversation:updated", { conversationId: note.conversationId, notesChanged: true });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/assign",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z.object({ agentId: z.string().cuid().nullable() }).parse(req.body);
      const where = {
        id: req.params.id,
        tenantId: req.tenantId,
        ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
      };
      const convo = await prisma.conversation.findFirst({ where });
      if (!convo) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      if (body.agentId) {
        const assignee = await findChatAssignee(req.tenantId!, body.agentId, convo.id);
        if (!assignee) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Assignee not found, or their role can't open this chat.");
      }
      const updated = await prisma.conversation.update({
        where,
        data: { agentId: body.agentId },
      });
      // Both the old and new Agent need to refetch through their access filters.
      emitToTenant(req.tenantId!, "conversation:assigned", {});
      if (body.agentId !== convo.agentId) {
        await logAudit({
          tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ConversationAssignment", resourceId: updated.id,
          oldValues: { agentId: convo.agentId }, newValues: { agentId: body.agentId }, ...extractRequestMeta(req),
        });
      }
      if (body.agentId && body.agentId !== convo.agentId) {
        void emitWebhookEvent(req.tenantId!, "CONVERSATION_ASSIGNED", {
          conversationId: updated.id,
          agentId: body.agentId,
          previousAgentId: convo.agentId,
        });
      }
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// --------------------------------------------------------------------------
// Conversation labels (V2 §3.3.5: Urgent, Follow-up, Closed, …)
// --------------------------------------------------------------------------

const labelSchema = z.object({
  label: z.string().trim().min(1).max(40).regex(/^[a-z0-9_-]+$/i, "Label may only contain letters, digits, -, _"),
});

router.post(
  "/:id/labels",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { label } = labelSchema.parse(req.body);
      const convo = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!convo) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      if (convo.labels.includes(label)) {
        res.json({ success: true, data: convo });
        return;
      }
      // Appended in the database, so two people labelling at once both succeed.
      await prisma.conversation.updateMany({
        where: { id: convo.id, tenantId: req.tenantId!, NOT: { labels: { has: label } } },
        data: { labels: { push: label } },
      });
      const updated = await prisma.conversation.findFirst({ where: { id: convo.id, tenantId: req.tenantId! } });
      emitToConversation(req.tenantId!, convo.id, "conversation:updated", { conversationId: convo.id });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id/labels/:label",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const label = req.params.label.trim();
      const convo = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!convo) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      // Removed in the database, so a label added meanwhile is kept.
      await prisma.$executeRaw`
        UPDATE "Conversation" SET "labels" = array_remove("labels", ${label})
        WHERE "id" = ${convo.id} AND "tenantId" = ${req.tenantId!}`;
      const updated = await prisma.conversation.findFirst({ where: { id: convo.id, tenantId: req.tenantId! } });
      emitToConversation(req.tenantId!, convo.id, "conversation:updated", { conversationId: convo.id });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Agent "is typing" ping — for WEBCHAT threads, pushed to the visitor's live
// stream so the widget shows a typing indicator. No persistence; best-effort.
router.post(
  "/:id/typing",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const convo = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) },
        select: { channel: true, channelUserId: true, lastInboundAt: true,
          wabaNumber: { select: { id: true, readReceiptsOnOpen: true, readReceiptsOnArrival: true, typingIndicatorEnabled: true } } },
      });
      if (convo?.channel === "WEBCHAT" && convo.channelUserId) {
        void publishWebchatTyping(req.tenantId!, convo.channelUserId).catch(
          () => undefined,
        );
      }
      if (convo?.channel === "WHATSAPP" && convo.wabaNumber?.typingIndicatorEnabled
        && (convo.wabaNumber.readReceiptsOnOpen || convo.wabaNumber.readReceiptsOnArrival) && convo.lastInboundAt
        && Date.now() - convo.lastInboundAt.getTime() < 24 * 60 * 60_000) {
        const tenantId = req.tenantId!;
        const numberId = convo.wabaNumber.id;
        const chatId = req.params.id;
        void (async () => {
          const redis = await getRedis();
          if (!await redis.set(`whatsapp:typing:${tenantId}:${chatId}`, "1", { EX: 20, NX: true })) return;
          const message = await prisma.message.findFirst({
            where: { conversationId: chatId, direction: "INBOUND", metaMessageId: { not: null },
              conversation: { tenantId, wabaNumberId: numberId, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) } },
            orderBy: { createdAt: "desc" },
            select: { metaMessageId: true },
          });
          if (!message?.metaMessageId) return;
          await sendWhatsAppReadReceipt({
            tenantId, numberId, providerMessageId: message.metaMessageId, typing: true,
          });
        })().catch(() => { /* Typing is best effort. */ });
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/reply",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = req.body && typeof req.body === "object" && "templateId" in req.body
        ? templateReplySchema.parse(req.body)
        : replySchema.parse(req.body);
      const { message, metaMessageId, conversation } = "templateId" in body
        ? await sendInboxApprovedTemplate({ ...inboxTemplateScope(req), ...body })
        : await sendConversationReply({
            tenantId: req.tenantId!,
            conversationId: req.params.id,
            body: await applyInboxSignature(req, body.body, !body.mediaUrl && body.includeSignature),
            mediaUrl: body.mediaUrl,
            mediaType: body.mediaType,
            replyToMessageId: body.replyToMessageId,
            actorImpersonating: req.impersonating || Boolean(req.actorUserId),
            actorAuthSessionVersion: req.authSessionVersion,
            actorPlatformSessionId: req.platformSessionId,
            actorUserId: req.userId,
            isHumanInboxReply: true,
            reason: "Inbox reply",
            // Preserve the existing inbox reply compliance behavior.
            enforceComplianceCheck: false,
          });

      const now = new Date();
      const updated = await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          agentId: conversation.agentId ?? req.userId,
          lastMessageAt: now,
          isActive: true,
          ...answeredFields(conversation, now),
        },
        include: {
          contact: true,
          agent: { select: { id: true, name: true } },
        },
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Message",
        resourceId: message.id,
        newValues: { conversationId: conversation.id, direction: "OUTBOUND" },
        ...extractRequestMeta(req),
      });

      const messageEnvelope = {
        conversationId: conversation.id,
        messageId: message.id,
        contactId: conversation.contactId,
        content: message.content,
        mediaUrl: message.mediaUrl,
        agentId: req.userId,
        createdAt: message.createdAt.toISOString(),
      };
      emitToConversation(
        req.tenantId!,
        conversation.id,
        "message:sent",
        messageEnvelope,
      );
      emitToConversation(req.tenantId!, conversation.id, "conversation:updated", {
        conversationId: conversation.id,
        lastMessageAt: now.toISOString(),
        lastOutboundAt: now.toISOString(),
        agentId: updated.agentId,
      });
      void emitWebhookEvent(req.tenantId!, "MESSAGE_SENT", messageEnvelope);

      res.json({
        success: true,
        data: { conversation: updated, message, metaMessageId },
      });
    } catch (err) {
      next(err);
    }
  },
);

const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  name: z.string().trim().max(200).optional(),
  address: z.string().trim().max(500).optional(),
});

// POST /conversations/:id/location — send a location pin from the inbox.
router.post(
  "/:id/location",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = locationSchema.parse(req.body);
      const { message, metaMessageId, conversation } = await sendConversationLocation({
        tenantId: req.tenantId!,
        conversationId: req.params.id,
        latitude: body.latitude,
        longitude: body.longitude,
        name: body.name,
        address: body.address,
        actorUserId: req.userId,
        isHumanInboxReply: true,
      });
      const now = new Date();
      const updated = await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          agentId: conversation.agentId ?? req.userId,
          lastMessageAt: now,
          isActive: true,
          ...answeredFields(conversation, now),
        },
        include: { contact: true, agent: { select: { id: true, name: true } } },
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Message",
        resourceId: message.id,
        newValues: { conversationId: conversation.id, direction: "OUTBOUND", type: "location" },
        ...extractRequestMeta(req),
      });
      const messageEnvelope = {
        conversationId: conversation.id,
        messageId: message.id,
        contactId: conversation.contactId,
        content: message.content,
        mediaUrl: null,
        agentId: req.userId,
        createdAt: message.createdAt.toISOString(),
      };
      emitToConversation(req.tenantId!, conversation.id, "message:sent", messageEnvelope);
      emitToConversation(req.tenantId!, conversation.id, "conversation:updated", {
        conversationId: conversation.id,
        lastMessageAt: now.toISOString(),
        lastOutboundAt: now.toISOString(),
        agentId: updated.agentId,
      });
      void emitWebhookEvent(req.tenantId!, "MESSAGE_SENT", messageEnvelope);
      res.json({ success: true, data: { conversation: updated, message, metaMessageId } });
    } catch (err) {
      next(err);
    }
  },
);

const reactSchema = z.object({
  messageId: z.string().min(1),
  // Empty string removes the agent's reaction.
  emoji: z.string().max(16),
});

// Ask a customer who uses a username to share their phone number (ADR-129).
router.post("/:id/phone-request", requirePermission(Permissions.CONVERSATION_REPLY), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { body } = z.object({ body: z.string().trim().min(1).max(1024) }).strict().parse(req.body);
    const { message } = await sendConversationInteractive({
      tenantId: req.tenantId!, conversationId: req.params.id, actorUserId: req.userId, isHumanInboxReply: true,
      message: { kind: "phone_request", body },
    });
    res.status(201).json({ success: true, data: { message } });
  } catch (err) { next(err); }
});

// Block or unblock the customer at Meta (ADR-129).
router.put("/:id/block", requirePermission(Permissions.CONVERSATION_REPLY), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { blocked } = z.object({ blocked: z.boolean() }).strict().parse(req.body);
    const result = await setWhatsAppBlocked(req.tenantId!, req.params.id, blocked);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ContactBlock", resourceId: result.contactId,
      newValues: { blocked }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { blocked } });
  } catch (err) { next(err); }
});

// POST /conversations/:id/react — react to a message with an emoji.
router.post(
  "/:id/react",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = reactSchema.parse(req.body);
      const { message } = await sendConversationReaction({
        tenantId: req.tenantId!,
        conversationId: req.params.id,
        messageId: body.messageId,
        emoji: body.emoji,
        actorUserId: req.userId,
      });
      res.json({ success: true, data: { message } });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/v1/conversations/:id/ai-summary
//
// Agent inbox AI helper (PRD-v2 §7: "AI summarizes each conversation,
// detects sentiment, recommends reply, extracts lead data..."). This
// closes the summary piece — exposes the existing summarizeConversation
// service over HTTP so the agent inbox UI can call it on demand.
//
// Tenant-scoped + agent-scoped: when the caller is an AGENT, we require
// the conversation to be assigned to them. BUSINESS_ADMIN / TEAM_LEAD
// can summarize any conversation in the tenant. Billed to the tenant
// via the existing runTenantLlmJson plumbing (assertCanAffordAi +
// debitAi); no separate quota.
const aiSummarySchema = z.object({
  focus: z.string().trim().min(1).max(200).optional(),
});

router.post(
  "/:id/ai-summary",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { focus } = aiSummarySchema.parse(req.body ?? {});
      const conversation = await prismaRead.conversation.findFirst({
        where: {
          id: req.params.id,
          tenantId: req.tenantId,
          ...conversationAssignmentScope(req.userRole, req.userId, req.customRole),
        },
        select: { id: true },
      });
      if (!conversation) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "Conversation not found.",
        );
      }

      // Pull the last 40 messages oldest-first so the summary preserves
      // chronological context. summarizeConversation re-slices to last
      // 40 internally but we cap here too so the prismaRead read stays
      // bounded regardless of conversation length.
      const recent = await prismaRead.message.findMany({
        where: { conversationId: conversation.id, hiddenInInbox: false },
        orderBy: { createdAt: "desc" },
        take: 40,
        select: { content: true, direction: true, createdAt: true },
      });
      const messages = recent.reverse().map((m) => ({
        content: m.content,
        direction: m.direction,
      }));

      const result = await summarizeConversation(req.tenantId!, {
        messages,
        focus,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Agent inbox AI helpers (PRD-v2 §7 part 2): the same scope guard as
// ai-summary applies to all three. Each route checks:
//   - tenantId matches the JWT
//   - if caller is AGENT, conversation must be assigned to them
// before hitting the LLM. Billed to tenant via runTenantLlmJson.
// ---------------------------------------------------------------------------

/**
 * Resolve the conversation under the agent-scope guard, then pull the
 * tenant name + contact name + last 40 messages — the joint dependency
 * surface for the three helpers below. Returns null when the lookup
 * fails the scope check (which the caller maps to 404).
 */
async function loadConversationForAi(args: {
  conversationId: string;
  tenantId: string;
  userRole: string | undefined;
  userId: string | undefined;
  chatAccess?: ChatAccess | null;
}) {
  const convo = await prismaRead.conversation.findFirst({
    where: {
      id: args.conversationId,
      tenantId: args.tenantId,
      ...conversationAssignmentScope(args.userRole, args.userId, args.chatAccess),
    },
    select: {
      id: true,
      contact: { select: { name: true } },
      tenant: { select: { name: true } },
    },
  });
  if (!convo) return null;
  const recent = await prismaRead.message.findMany({
    where: { conversationId: convo.id, hiddenInInbox: false },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: { content: true, direction: true },
  });
  return {
    convoId: convo.id,
    contactName: convo.contact?.name ?? "Customer",
    businessName: convo.tenant?.name ?? "our team",
    messages: recent.reverse(),
  };
}

const replySuggestSchema = z.object({
  languageHint: z.string().trim().min(1).max(40).optional(),
});

router.post(
  "/:id/ai-reply-suggest",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { languageHint } = replySuggestSchema.parse(req.body ?? {});
      const loaded = await loadConversationForAi({
        conversationId: req.params.id,
        tenantId: req.tenantId!,
        userRole: req.userRole,
        chatAccess: req.customRole,
        userId: req.userId,
      });
      if (!loaded) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      const suggestions = await suggestReplies(req.tenantId!, {
        conversationContext: loaded.messages,
        contactName: loaded.contactName,
        businessName: loaded.businessName,
        languageHint,
      });
      res.json({ success: true, data: { suggestions } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/ai-sentiment",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const loaded = await loadConversationForAi({
        conversationId: req.params.id,
        tenantId: req.tenantId!,
        userRole: req.userRole,
        chatAccess: req.customRole,
        userId: req.userId,
      });
      if (!loaded) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      const result = await analyzeSentiment(req.tenantId!, loaded.messages);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// Default lead-extract field set — the agent can override per-call by
// passing `fields`. Kept short on purpose so the LLM has clear targets.
const DEFAULT_LEAD_FIELDS: Record<string, string> = {
  name: "full name of the person",
  email: "email address",
  phone: "phone number in any format",
  intent: "what the customer wants (1 short phrase)",
  urgency: '"high" | "normal" | "low" — how time-sensitive',
};

const extractLeadSchema = z.object({
  fields: z.record(z.string().min(1).max(64), z.string().min(1).max(200)).optional(),
});

router.post(
  "/:id/ai-extract-lead",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { fields } = extractLeadSchema.parse(req.body ?? {});
      const loaded = await loadConversationForAi({
        conversationId: req.params.id,
        tenantId: req.tenantId!,
        userRole: req.userRole,
        chatAccess: req.customRole,
        userId: req.userId,
      });
      if (!loaded) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }
      // Concatenate all inbound messages so the extractor sees the
      // customer's actual content, not the agent's replies. If no
      // inbound exists, fall back to the whole transcript.
      const inboundText = loaded.messages
        .filter((m) => m.direction === "INBOUND")
        .map((m) => m.content)
        .join("\n");
      const text = inboundText || loaded.messages.map((m) => m.content).join("\n");

      const result = await extractStructuredData(req.tenantId!, {
        text,
        fields: fields ?? DEFAULT_LEAD_FIELDS,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/conversations/:id/ai-route-agent
 *
 * Suggest the best agent to assign this conversation to (PRD §7). The
 * actual assignment still happens via the existing
 * PATCH /:id/assignee path; this route only produces a recommendation
 * + rationale. AGENTs can't call it — they're already the candidate
 * pool. BUSINESS_ADMIN / TEAM_LEAD only.
 */
router.post(
  "/:id/ai-route-agent",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      if (req.userRole !== "BUSINESS_ADMIN" && req.userRole !== "TEAM_LEAD") {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Only BUSINESS_ADMIN or TEAM_LEAD can request agent routing.",
        );
      }
      const suggestion = await routeBestAgent({
        tenantId: req.tenantId!,
        conversationId: req.params.id,
      });
      if (!suggestion) {
        // No active agents on the tenant — operator needs to invite
        // someone before assignment makes sense.
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "No active agents available to assign this conversation.",
        );
      }
      res.json({ success: true, data: suggestion });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// Payments in chat (Phase 2c). Creates a payment link on the
// TENANT's own gateway account and sends it as a reply; a follow-up
// endpoint polls the link and flips the commerce Order to PAID.
// ----------------------------------------------------------------------------

const paymentLinkSchema = z.object({
  /** Smallest currency unit (paise / cents). */
  amount: z.number().int().min(100).max(10_000_000),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, "Currency must be a 3-letter ISO code")
    .optional(),
  description: z.string().trim().min(3).max(500),
});

router.post(
  "/:id/payment-link",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = paymentLinkSchema.parse(req.body);
      const result = await requestPaymentInConversation({
        tenantId: req.tenantId!,
        conversationId: req.params.id,
        amount: body.amount,
        currency: body.currency,
        description: body.description,
        actorUserId: req.userId,
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "payment_link",
        resourceId: result.orderId,
        newValues: {
          conversationId: req.params.id,
          amount: body.amount,
          currency: body.currency ?? "INR",
          paymentLinkId: result.paymentLinkId,
        },
        ...extractRequestMeta(req),
      });

      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/payment-link/:orderId/refresh",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await refreshPaymentStatus({
        tenantId: req.tenantId!,
        conversationId: req.params.id,
        orderId: req.params.orderId,
        actorUserId: req.userId,
        actorRole: req.userRole,
        chatAccess: req.customRole,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
