// Custom roles (ADR-073): Business admins define roles on top of Team lead or
// Agent. Assigning a role to a member is PATCH /teams/members/:id.
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { createCustomRole, deleteCustomRole, listCustomRoles, updateCustomRole } from "../services/customRole.service";
import { CRM_SCOPES } from "../services/crmAccess.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireRole(UserRole.BUSINESS_ADMIN));

const rules = {
  name: z.string().trim().min(1).max(60),
  permissions: z.array(z.string().min(1).max(60)).max(60),
  chatScope: z.enum(["all", "team", "assigned"]).default("all"),
  maskPhone: z.boolean().default(false),
  allowExport: z.boolean().default(true),
  // ADR-087
  numberIds: z.array(z.string().trim().min(1).max(40)).max(50).default([]),
  signReplies: z.boolean().default(false),
  sessionHours: z.number().int().min(1).max(720).nullable().default(null),
  crmScope: z.enum(CRM_SCOPES).nullable().default(null),
};
const createSchema = z.object({ ...rules, baseRole: z.enum([UserRole.TEAM_LEAD, UserRole.AGENT]) });
const updateSchema = z.object(rules);

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listCustomRoles(req.tenantId!) });
  } catch (err) { next(err); }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    const role = await createCustomRole(req.tenantId!, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "CustomRole", resourceId: role.id, newValues: body, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: role });
  } catch (err) { next(err); }
});

router.put("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const { before, after } = await updateCustomRole(req.tenantId!, req.params.id, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "CustomRole", resourceId: after.id, oldValues: before, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: after });
  } catch (err) { next(err); }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const gone = await deleteCustomRole(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "CustomRole", resourceId: gone.id, oldValues: gone, ...extractRequestMeta(req) });
    res.json({ success: true, data: gone });
  } catch (err) { next(err); }
});

export default router;
