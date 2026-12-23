// ============================================================================
// Automation rules (Settings → Automation) — tenant-scoped CRUD. Gated by
// TEAM_MANAGE. Presets reuse the existing inbound WhatsApp rule runner.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { MACRO_ACTION_TYPES } from "../services/macro.service";
import {
  AUTOMATION_EVENTS,
  CONDITION_OPERATORS,
  createRule,
  deleteRule,
  getRule,
  listRules,
  updateRule,
} from "../services/automationRule.service";
import { testRule } from "../services/automationRunner.service";
import { conversationAssignmentScope } from "../services/conversationAccess";
import { autoLabelPresetCatalog, installAutoLabelPreset } from "../services/autoLabelPresets.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const conditionSchema = z.object({
  field: z.string().trim().min(1).max(80),
  operator: z.enum(CONDITION_OPERATORS),
  value: z.string().max(500).optional().default(""),
});
const actionSchema = z.object({
  type: z.enum(MACRO_ACTION_TYPES),
  value: z.string().max(2000).optional().default(""),
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  eventType: z.enum(AUTOMATION_EVENTS),
  conditions: z.array(conditionSchema).max(25).optional(),
  actions: z.array(actionSchema).min(1).max(25),
  active: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  eventType: z.enum(AUTOMATION_EVENTS).optional(),
  conditions: z.array(conditionSchema).max(25).optional(),
  actions: z.array(actionSchema).min(1).max(25).optional(),
  active: z.boolean().optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listRules(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/label-presets", (_req: RequestWithAuth, res: Response) => {
  res.json({ success: true, data: autoLabelPresetCatalog() });
});

router.post("/label-presets/:key", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await installAutoLabelPreset(req.tenantId!, req.userId!, req.params.key) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getRule(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/", auditAfter("CREATE", "AutomationRule"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createRule(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", auditAfter("UPDATE", "AutomationRule"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateRule(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", auditAfter("DELETE", "AutomationRule"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteRule(req.tenantId!, req.params.id);
    res.json({ success: true, data: null });
  } catch (err) {
    next(err);
  }
});

// Dry-run a rule against a real conversation. apply=false (default) previews
// what would change; apply=true actually mutates the conversation.
const testSchema = z.object({
  conversationId: z.string().min(1),
  apply: z.boolean().optional(),
});

router.post("/:id/test", requirePermission(Permissions.CONVERSATION_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = testSchema.parse(req.body);
    const result = await testRule(
      req.tenantId!,
      req.params.id,
      body.conversationId,
      body.apply ?? false,
      { conversationScope: conversationAssignmentScope(req.userRole, req.userId, req.customRole) },
    );
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
