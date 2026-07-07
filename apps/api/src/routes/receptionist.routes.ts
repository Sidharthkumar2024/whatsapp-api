// ============================================================================
// AI Receptionist config (Phase B). GET current config + capability
// readiness; PUT to update. Gated by aiAgents feature.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getReceptionistConfig,
  saveReceptionistConfig,
} from "../services/receptionist.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("aiAgents"));

router.get(
  "/",
  requirePermission(Permissions.AI_AGENT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getReceptionistConfig(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

const updateSchema = z.object({
  enabled: z.boolean().optional(),
  autoReply: z.boolean().optional(),
  booking: z.boolean().optional(),
  payments: z.boolean().optional(),
  reviewRequest: z.boolean().optional(),
  reviewDelayHours: z.number().int().min(0).max(168).optional(),
  reviewLink: z.string().trim().url().max(500).nullable().optional(),
  greeting: z.string().trim().max(500).nullable().optional(),
});

router.put(
  "/",
  requirePermission(Permissions.AI_AGENT_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const config = await saveReceptionistConfig(req.tenantId!, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ai_receptionist",
        resourceId: req.tenantId!,
        newValues: { enabled: config.enabled, autoReply: config.autoReply },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
