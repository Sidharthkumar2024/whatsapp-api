// ============================================================================
// Email marketing — broadcast to a segment. Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { emailBroadcastToSegment } from "../services/emailMarketing.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const broadcastSchema = z.object({
  segmentId: z.string().min(1),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20000),
});

router.post("/broadcast", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { segmentId, subject, body } = broadcastSchema.parse(req.body);
    const result = await emailBroadcastToSegment(req.tenantId!, segmentId, subject, body);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
