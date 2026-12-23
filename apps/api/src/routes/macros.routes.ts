// ============================================================================
// Macros (Settings → Macros) — tenant-scoped CRUD for saved multi-action
// snippets. Gated by TEAM_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  MACRO_ACTION_TYPES,
  createMacro,
  deleteMacro,
  getMacro,
  listMacros,
  updateMacro,
} from "../services/macro.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const actionSchema = z.object({
  type: z.enum(MACRO_ACTION_TYPES),
  value: z.string().max(2000).optional().default(""),
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  actions: z.array(actionSchema).min(1).max(25),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  actions: z.array(actionSchema).min(1).max(25).optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listMacros(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getMacro(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/", auditAfter("CREATE", "Macro"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createMacro(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", auditAfter("UPDATE", "Macro"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateMacro(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", auditAfter("DELETE", "Macro"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteMacro(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
