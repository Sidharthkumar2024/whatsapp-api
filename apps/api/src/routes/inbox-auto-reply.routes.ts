// ============================================================================
// Built-in welcome and away messages (Automation → Built-ins).
// GET is readable by anyone who can manage flows; PUT changes customer-facing
// automatic messages, so it is audited.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getInboxAutoReply, MAX_AUTO_REPLY_LENGTH, updateInboxAutoReply } from "../services/inboxAutoReply.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.FLOW_PUBLISH));

const putSchema = z.object({
  welcomeEnabled: z.boolean().optional(),
  welcomeText: z.string().max(MAX_AUTO_REPLY_LENGTH).optional(),
  welcomeFlowId: z.string().trim().max(64).nullable().optional(),
  awayEnabled: z.boolean().optional(),
  awayText: z.string().max(MAX_AUTO_REPLY_LENGTH).optional(),
  awayEveryHours: z.number().int().min(1).max(168).optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getInboxAutoReply(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = putSchema.parse(req.body);
    const before = await getInboxAutoReply(req.tenantId!);
    const after = await updateInboxAutoReply(req.tenantId!, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "InboxAutoReply",
      oldValues: before,
      newValues: after,
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: after });
  } catch (err) {
    next(err);
  }
});

export default router;
