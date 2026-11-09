// ============================================================================
// Customer-facing Support tickets. A business (tenant) raises help requests to
// its partner / the platform and follows the conversation here. Partner-side
// handling lives in partner.routes.ts (/partner/tickets); this is the other end
// of the same SupportTicket model. Internal partner notes are never exposed.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { SupportTicketPriority } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, SUPPORT_QUESTION_MAX_LENGTH, UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { answerSupportQuestion } from "../services/supportAnswer.service";
import {
  listCustomerTickets,
  getCustomerTicket,
  createCustomerTicket,
  customerReplyToTicket,
} from "../services/supportTicket.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const createSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  initialMessage: z.string().trim().min(1).max(5000),
  priority: z.nativeEnum(SupportTicketPriority).optional(),
});

const replySchema = z.object({
  content: z.string().trim().min(1).max(5000),
});

const askSchema = z.object({
  question: z.string().trim().min(3).max(SUPPORT_QUESTION_MAX_LENGTH),
  useWorkspaceCredits: z.literal(true),
}).strict();

const askLimiter = redisRateLimit({
  name: "support-guidance",
  windowMs: 60_000,
  max: 5,
  key: (req) => (req as RequestWithAuth).tenantId!,
});

router.post(
  "/ask",
  requireRole(UserRole.BUSINESS_ADMIN),
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
  (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (req.impersonating) return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "AI answers are unavailable during impersonation."));
    next();
  },
  askLimiter,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    try {
      const { question } = askSchema.parse(req.body);
      res.json({ success: true, data: await answerSupportQuestion(req.tenantId!, question) });
    } catch (error) {
      next(error);
    }
  },
);

// List the tenant's own tickets (newest activity first, open before closed).
router.get(
  "/",
  requirePermission(Permissions.SUPPORT_TICKET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listCustomerTickets(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

// One ticket with its customer-visible message thread.
router.get(
  "/:id",
  requirePermission(Permissions.SUPPORT_TICKET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getCustomerTicket(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

// Open a new ticket (subject + first message).
router.post(
  "/",
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const ticket = await createCustomerTicket({
        tenantId: req.tenantId!,
        createdByUserId: req.userId!,
        subject: body.subject,
        initialMessage: body.initialMessage,
        priority: body.priority,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "SupportTicket",
        resourceId: ticket.id,
        newValues: { subject: ticket.subject, priority: ticket.priority },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: ticket });
    } catch (err) {
      next(err);
    }
  },
);

// Reply to an existing ticket.
router.post(
  "/:id/replies",
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = replySchema.parse(req.body);
      const message = await customerReplyToTicket({
        tenantId: req.tenantId!,
        userId: req.userId!,
        ticketId: req.params.id,
        content: body.content,
      });
      res.status(201).json({ success: true, data: message });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
