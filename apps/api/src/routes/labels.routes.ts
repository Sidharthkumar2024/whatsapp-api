// ============================================================================
// Labels (Settings → Labels) — tenant-scoped CRUD for conversation label
// definitions. Gated by TEAM_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { conversationAssignmentScope } from "../services/conversationAccess";
import {
  createLabel,
  deleteLabel,
  listLabels,
  updateLabel,
} from "../services/label.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.string().trim().max(9).optional(),
  description: z.string().trim().max(200).optional(),
  parentId: z.string().cuid().nullable().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  color: z.string().trim().max(9).optional(),
  description: z.string().trim().max(200).nullable().optional(),
  parentId: z.string().cuid().nullable().optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const scope = conversationAssignmentScope(req.userRole, req.userId, req.customRole);
    res.json({ success: true, data: await listLabels(req.tenantId!, scope) });
  } catch (err) {
    next(err);
  }
});

router.post("/", auditAfter("CREATE", "Label"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createLabel(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", auditAfter("UPDATE", "Label"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateLabel(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", auditAfter("DELETE", "Label"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteLabel(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
