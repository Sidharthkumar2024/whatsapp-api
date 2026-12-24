// ============================================================================
// SuperAdmin cross-tenant support + escalation console. Platform operators see
// EVERY tenant's support tickets (no partner/customer scoping), reply as the
// support side, add internal notes, and escalate/resolve/close/reopen. This is
// the platform end of the same SupportTicket model used by customers/partners.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { SupportTicketPriority, SupportTicketStatus } from "@nexaflow/db";
import { Permissions, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { notifyTenantRoles } from "../services/notification.service";
import {
  getPlatformTicket,
  listPlatformTickets,
  listPlatformTicketWorkspaces,
  platformReplyToTicket,
  updatePlatformTicket,
} from "../services/supportTicket.service";

const router = Router();
router.use(
  requireAuth,
  requireRole(UserRole.SUPER_ADMIN),
  requirePermission(Permissions.SUPPORT_TICKET_MANAGE),
);

const listSchema = z.object({
  status: z.nativeEnum(SupportTicketStatus).optional(),
  priority: z.nativeEnum(SupportTicketPriority).optional(),
  tenantId: z.string().trim().min(1).max(64).optional(),
  search: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

router.get("/workspaces", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const query = z.object({ search: z.string().trim().max(120).optional() }).parse(req.query);
    res.json({ success: true, data: await listPlatformTicketWorkspaces(query.search) });
  } catch (error) { next(error); }
});

const replySchema = z.object({
  content: z.string().trim().min(1).max(5000),
  internalNote: z.boolean().optional(),
});

const updateSchema = z
  .object({
    status: z.nativeEnum(SupportTicketStatus).optional(),
    priority: z.nativeEnum(SupportTicketPriority).optional(),
  })
  .refine((body) => body.status !== undefined || body.priority !== undefined, {
    message: "Provide a status or priority to update.",
  });

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const filter = listSchema.parse(req.query);
      res.json({ success: true, data: await listPlatformTickets(filter) });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getPlatformTicket(req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/replies",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = replySchema.parse(req.body);
      const message = await platformReplyToTicket({
        platformUserId: req.userId!,
        ticketId: req.params.id,
        content: body.content,
        internalNote: body.internalNote,
      });
      const ticket = await getPlatformTicket(req.params.id);
      await logAudit({
        tenantId: ticket?.tenantId ?? null, userId: req.userId!, action: body.internalNote ? "ANNOTATE" : "REPLY",
        resource: "SupportTicket", resourceId: req.params.id,
        newValues: { messageId: message.id, internalNote: body.internalNote ?? false }, ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: message });
      // Fire-and-forget: a customer-visible reply notifies the ticket tenant's
      // admins. Never blocks or fails the reply (already sent above).
      if (!body.internalNote) {
        void (async () => {
          if (!ticket) return;
          await notifyTenantRoles({
            tenantId: ticket.tenantId,
            // A partner raises its own tickets with the platform too.
            roles: [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD, UserRole.WHITE_LABEL_ADMIN],
            type: "SUPPORT_REPLY",
            title: `Support replied to "${ticket.subject}"`,
            linkUrl: "/dashboard/support",
          });
        })().catch(() => undefined);
      }
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const ticket = await updatePlatformTicket({
        ticketId: req.params.id,
        status: body.status,
        priority: body.priority,
      });
      await logAudit({
        // Audit against the affected customer tenant so it shows in that
        // tenant's trail that platform support changed the ticket.
        tenantId: ticket.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "SupportTicket",
        resourceId: ticket.id,
        newValues: { status: body.status, priority: body.priority },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: ticket });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
