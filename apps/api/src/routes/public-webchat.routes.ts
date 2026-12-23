import { Router, Response, NextFunction, Request } from "express";
import { z } from "zod";
import { prisma, ConversationChannel, MessageDirection } from "@nexaflow/db";
import { ingestInboundChannelMessage, channelContactKey } from "../services/channelIngest.service";
import { buildWebchatWidgetJs } from "../services/webchatWidget.service";
import { subscribeWebchat } from "../services/webchatStream.service";
import { assertChannelAvailable } from "../services/channelAvailability.service";

// Public web-chat channel (T-042). Unauthenticated widget endpoints:
//   POST /:tenantId/message  — visitor sends a message (lands in the inbox)
//   GET  /:tenantId/messages — visitor polls the thread (agent replies)
// Identity is a client-generated sessionId (opaque). Rate-limited at the
// mount. Outbound agent replies to web-chat are persisted by the inbox and
// surfaced here on poll; a live socket transport is a follow-up.

const router = Router();
router.use("/:tenantId", async (req, _res, next) => {
  try { const { tenantId } = paramsSchema.parse(req.params); await assertChannelAvailable("WEBCHAT", tenantId); next(); } catch (error) { next(error); }
});

const paramsSchema = z.object({
  tenantId: z.string().trim().min(1).max(64),
});

const messageSchema = z.object({
  sessionId: z.string().trim().min(6).max(120),
  text: z.string().trim().min(1).max(4096),
  name: z.string().trim().max(120).optional(),
  clientMessageId: z.string().uuid().optional(),
  replyId: z.string().trim().min(1).max(256).optional(),
});

const pollSchema = z.object({
  sessionId: z.string().trim().min(6).max(120),
  // Only return messages created after this ISO timestamp (long-poll cursor).
  since: z.string().datetime().optional(),
});

const widgetQuerySchema = z.object({
  title: z.string().trim().max(60).optional(),
  greeting: z.string().trim().max(200).optional(),
  color: z.string().trim().max(9).optional(),
  position: z.enum(["right", "left"]).optional(),
  icon: z.enum(["chat", "help", "support", "sparkles"]).optional(),
});

// Public, cacheable widget script embedded on a tenant's site. Keyed by
// tenantId only (no DB read) — the script talks to the message/poll
// endpoints below.
router.get(
  "/:tenantId/widget.js",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const { tenantId } = paramsSchema.parse(req.params);
      const opts = widgetQuerySchema.parse(req.query);
      res
        .type("application/javascript")
        .set("Cross-Origin-Resource-Policy", "cross-origin")
        .set("Cache-Control", "public, max-age=300")
        .send(buildWebchatWidgetJs(tenantId, opts));
    } catch (err) {
      next(err);
    }
  },
);

// Live stream (SSE) — the widget's EventSource connects here to receive agent
// replies instantly. Falls back to the poll endpoint if this drops.
router.get(
  "/:tenantId/stream",
  async (req: Request, res: Response, next: NextFunction) => {
    let tenantId: string;
    let sessionId: string;
    try {
      tenantId = paramsSchema.parse(req.params).tenantId;
      sessionId = z.string().trim().min(6).max(120).parse(req.query.sessionId);
    } catch (err) {
      next(err);
      return;
    }

    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Disable proxy buffering (nginx) so events flush immediately.
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders?.();
    res.write(": connected\n\n");

    let unsubscribe: (() => Promise<void>) | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let closed = false;
    const cleanup = () => {
      closed = true;
      if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
      const release = unsubscribe;
      unsubscribe = null;
      if (release) void release().catch(() => undefined);
    };
    // Listen before awaiting Redis: the browser may leave while subscribe is
    // still pending. A late subscription must be released immediately.
    res.on("close", cleanup);
    try {
      const release = await subscribeWebchat(tenantId, sessionId, (raw) => {
        if (!closed) res.write(`data: ${raw}\n\n`);
      });
      if (closed) { await release(); return; }
      unsubscribe = release;
    } catch {
      // Redis unavailable — end the stream so the widget falls back to poll.
      if (!closed) { res.write("event: unavailable\ndata: {}\n\n"); res.end(); }
      return;
    }

    // Heartbeat keeps intermediaries from closing an idle connection.
    heartbeat = setInterval(() => { if (!closed) res.write(": ping\n\n"); }, 25000);
  },
);

router.post(
  "/:tenantId/message",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { tenantId } = paramsSchema.parse(req.params);
      const body = messageSchema.parse(req.body);
      const result = await ingestInboundChannelMessage({
        tenantId,
        channel: ConversationChannel.WEBCHAT,
        externalId: body.sessionId,
        displayName: body.name,
        text: body.text,
        ...(body.clientMessageId ? { clientMessageId: body.clientMessageId, inboundAt: new Date(), nativeReplyEligible: true } : {}),
        ...(body.replyId ? { inboundReplyId: body.replyId } : {}),
      });
      res.status(201).json({ success: true, data: { messageId: result.messageId } });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:tenantId/messages",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { tenantId } = paramsSchema.parse(req.params);
      const q = pollSchema.parse(req.query);

      // Resolve the web-chat contact + its active conversation by session.
      const key = channelContactKey(ConversationChannel.WEBCHAT, q.sessionId);
      const contact = await prisma.contact.findUnique({
        where: { tenantId_phoneNumber: { tenantId, phoneNumber: key } },
        select: { id: true },
      });
      if (!contact) {
        res.json({ success: true, data: [] });
        return;
      }
      const conversation = await prisma.conversation.findFirst({
        where: {
          tenantId,
          contactId: contact.id,
          channel: ConversationChannel.WEBCHAT,
          isActive: true,
        },
        select: { id: true },
      });
      if (!conversation) {
        res.json({ success: true, data: [] });
        return;
      }

      const messages = await prisma.message.findMany({
        where: {
          conversationId: conversation.id,
          conversation: { tenantId },
          OR: [{ direction: MessageDirection.INBOUND }, { direction: MessageDirection.OUTBOUND, status: { in: ["SENT", "DELIVERED", "READ"] } }],
          ...(q.since ? { updatedAt: { gt: new Date(q.since) } } : {}),
        },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: 100,
        select: {
          id: true,
          direction: true,
          content: true,
          mediaUrl: true,
          createdAt: true,
          updatedAt: true,
          nativePayload: true,
        },
      });

      res.json({
        success: true,
        data: messages.map((m) => ({
          id: m.id,
          // From the visitor's perspective: their own inbound vs. the
          // business's outbound reply.
          from: m.direction === MessageDirection.INBOUND ? "visitor" : "business",
          text: m.content,
          mediaUrl: m.mediaUrl,
          at: m.direction === MessageDirection.OUTBOUND ? m.updatedAt : m.createdAt,
          cursorAt: m.updatedAt,
          ...(m.nativePayload ? { payload: m.nativePayload } : {}),
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
