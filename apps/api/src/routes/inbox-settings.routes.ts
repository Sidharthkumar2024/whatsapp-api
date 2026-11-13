// Inbox settings that apply to the whole workspace. Today: whether new chats
// are auto-assigned (round-robin to available agents) or left unassigned.
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

router.get("/", requirePermission(Permissions.CONVERSATION_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const t = await prisma.tenant.findUnique({ where: { id: req.tenantId! }, select: { inboxAutoAssign: true } });
    const canManageAutoAssign = RolePermissions[req.userRole!]?.includes(Permissions.TEAM_MANAGE) &&
      (!req.customRole || req.customRole.permissions.includes(Permissions.TEAM_MANAGE));
    res.json({ success: true, data: { autoAssign: t?.inboxAutoAssign ?? true, canManageAutoAssign } });
  } catch (err) {
    next(err);
  }
});

router.put("/", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { autoAssign } = z.object({ autoAssign: z.boolean() }).strict().parse(req.body);
    await prisma.tenant.update({ where: { id: req.tenantId! }, data: { inboxAutoAssign: autoAssign } });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "InboxSettings", resourceId: req.tenantId!,
      newValues: { autoAssign }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { autoAssign } });
  } catch (err) {
    next(err);
  }
});

export default router;
