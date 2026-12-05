// ============================================================================
// Kanban board — scoped conversation reads and atomic label changes.
// ============================================================================

import { requireFeature } from "../services/features.service";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { getBoard, moveBoardConversation } from "../services/kanban.service";
import { conversationAssignmentScope } from "../services/conversationAccess";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("crm"), requirePermission(Permissions.CONVERSATION_READ));

router.get("/board", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const scope = conversationAssignmentScope(req.userRole, req.userId, req.customRole);
    const data = await getBoard(req.tenantId!, scope, req.customRole?.maskPhone ?? false);
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

const moveSchema = z.object({ fromLabelId: z.string().cuid().nullable(), toLabelId: z.string().cuid().nullable() }).strict();

router.patch("/board/:id", requirePermission(Permissions.CONVERSATION_REPLY), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const move = moveSchema.parse(req.body);
    const scope = conversationAssignmentScope(req.userRole, req.userId, req.customRole);
    const data = await moveBoardConversation({ tenantId: req.tenantId!, id: req.params.id, scope, ...move });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
