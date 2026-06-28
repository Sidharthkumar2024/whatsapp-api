// ============================================================================
// AI Usage Report — per-tenant token + cost breakdown. Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { getUsageReport } from "../services/aiUsageReport.service";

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

export default router;
