// ============================================================================
// Kanban board — conversations grouped into label columns. Read-only; moves are
// performed by the existing /conversations/:id/labels endpoints.
// ============================================================================

import { requireFeature } from "../services/features.service";
import { Router, Response, NextFunction } from "express";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { getBoard } from "../services/kanban.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("crm"), requirePermission(Permissions.CONVERSATION_READ));

router.get("/board", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getBoard(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

export default router;
