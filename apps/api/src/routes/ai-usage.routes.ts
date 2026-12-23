// ============================================================================
// AI Usage Report — per-tenant token + cost breakdown. Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { prisma } from "@nexaflow/db";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { z } from "zod";
import { getUsageReport } from "../services/aiUsageReport.service";
import { AI_LIMIT_MAX_CAP_CENTS, AI_LIMIT_MAX_CHAT_REPLIES, getAiLimits, setAiLimits } from "../services/aiLimits.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

router.get("/report", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const sinceDays = Number(req.query.sinceDays) || 30;
    res.json({ success: true, data: await getUsageReport(req.tenantId!, sinceDays) });
  } catch (err) {
    next(err);
  }
});

router.get("/key-activity", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await prisma.auditLog.findMany({
      where: { tenantId: req.tenantId!, resource: { in: ["AiProviderConfig", "AiLimits"] } },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: { id: true, action: true, resource: true, createdAt: true, user: { select: { name: true } } },
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

// AI limits (ADR-077). Reading and changing need TEAM_MANAGE (business admins).
router.get("/limits", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getAiLimits(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

const limitsSchema = z.object({
  monthlyCapCents: z.number().int().min(0).max(AI_LIMIT_MAX_CAP_CENTS).nullable(),
  dailyCapCents: z.number().int().min(0).max(AI_LIMIT_MAX_CAP_CENTS).nullable().optional(),
  chatReplyCap: z.number().int().min(1).max(AI_LIMIT_MAX_CHAT_REPLIES).nullable(),
});
router.put("/limits", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = limitsSchema.parse(req.body);
    const { before, after } = await setAiLimits(req.tenantId!, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "AiLimits", resourceId: req.tenantId!, oldValues: before ?? undefined, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: after });
  } catch (err) {
    next(err);
  }
});

export default router;
