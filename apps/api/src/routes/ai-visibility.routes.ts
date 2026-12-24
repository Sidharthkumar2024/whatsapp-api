// ============================================================================
// AI Search Visibility (Phase C). Manage tracked queries, run an on-demand
// check, and read the report summary. Gated by the aiStudio feature.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getVisibilitySummary,
  runVisibilityCheck,
} from "../services/aiVisibility.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("aiStudio"));

// List queries (with their latest check) + summary.
router.get(
  "/",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const [queries, summary] = await Promise.all([
        prisma.aiVisibilityQuery.findMany({
          where: { tenantId: req.tenantId! },
          orderBy: { createdAt: "desc" },
          include: {
            checks: {
              orderBy: { checkedAt: "desc" },
              take: 1,
            },
          },
        }),
        getVisibilitySummary(req.tenantId!),
      ]);
      res.json({
        success: true,
        data: {
          summary,
          queries: queries.map((q) => {
            const latest = q.checks[0];
            return {
              id: q.id,
              query: q.query,
              businessName: q.businessName,
              isActive: q.isActive,
              latest: latest
                ? {
                    mentioned: latest.mentioned,
                    position: latest.position,
                    competitors: latest.competitors
                      ? (JSON.parse(latest.competitors) as string[])
                      : [],
                    checkedAt: latest.checkedAt,
                  }
                : null,
            };
          }),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const createSchema = z.object({
  query: z.string().trim().min(5).max(200),
  businessName: z.string().trim().min(1).max(160).optional(),
});

router.post(
  "/",
  auditAfter("CREATE", "AiVisibilityQuery"),
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      // Default the tracked business name to the tenant's name.
      const tenant = await prisma.tenant.findUnique({
        where: { id: req.tenantId! },
        select: { name: true },
      });
      const created = await prisma.aiVisibilityQuery.create({
        data: {
          tenantId: req.tenantId!,
          query: body.query,
          businessName: body.businessName ?? tenant?.name ?? "our business",
          createdByUserId: req.userId,
        },
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  auditAfter("DELETE", "AiVisibilityQuery"),
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.aiVisibilityQuery.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId! },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Query not found.");
      }
      await prisma.aiVisibilityQuery.delete({ where: { id: existing.id } });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// On-demand check (costs AI credits). The weekly worker does this
// automatically; this button lets the operator refresh now.
router.post(
  "/:id/check",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await runVisibilityCheck(req.tenantId!, req.params.id);
      if (!result) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Check could not run — the AI provider is not configured or the query was not found.",
        );
      }
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "ai_visibility_check",
        resourceId: req.params.id,
        newValues: { mentioned: result.mentioned, position: result.position },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
