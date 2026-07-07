// ============================================================================
// NPS surveys (Phase C). Send an NPS ask to a conversation + read the
// score summary and recent responses.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getNpsSummary, sendNpsAsk } from "../services/nps.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

// Summary + recent responses for the report.
router.get(
  "/",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const [summary, recent] = await Promise.all([
        getNpsSummary(req.tenantId!),
        prisma.npsResponse.findMany({
          where: { tenantId: req.tenantId! },
          orderBy: { createdAt: "desc" },
          take: 50,
          include: { contact: { select: { name: true, phoneNumber: true } } },
        }),
      ]);
      res.json({
        success: true,
        data: {
          summary,
          recent: recent.map((r) => ({
            id: r.id,
            score: r.score,
            category: r.category,
            comment: r.comment,
            createdAt: r.createdAt,
            contact: r.contact,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const sendSchema = z.object({
  conversationId: z.string().cuid(),
  question: z.string().trim().max(500).optional(),
});

router.post(
  "/send",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = sendSchema.parse(req.body);
      const result = await sendNpsAsk({
        tenantId: req.tenantId!,
        conversationId: body.conversationId,
        question: body.question,
        actorUserId: req.userId,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "nps_ask",
        resourceId: result.contactId,
        newValues: { conversationId: body.conversationId },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
