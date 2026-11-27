// ============================================================================
// Automation → Auto reminders. Rules, settings, recipes and the delivery log.
// Reading needs flow:publish; every change is audited.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { requireFeature } from "../services/features.service";
import {
  createReminderRule, deleteReminderRule, getReminderSettings, listReminderLog, listReminderRules,
  updateReminderRule, updateReminderSettings,
} from "../services/reminder.service";
import { RECIPES, RULE_KINDS } from "../services/reminderRules";
import { CLAIM_STATUSES, listPaymentClaims, resolvePaymentClaim } from "../services/paymentClaim.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.FLOW_PUBLISH), requireFeature("flows"));

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");
const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  sendFrom: HHMM.optional(),
  sendUntil: HHMM.optional(),
  maxPerContactPerDay: z.number().int().min(0).max(20).optional(),
  skipIfLateMinutes: z.number().int().min(0).max(10080).optional(),
  testMode: z.boolean().optional(),
  testNumber: z.string().trim().max(20).nullable().optional(),
}).strict();
const param = z.string().max(200).refine((v) => !/[\r\n\t]/.test(v), "Template values must be one line");
const ruleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(RULE_KINDS as [string, ...string[]]),
  recipe: z.string().max(40).nullable().optional(),
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()),
  templateName: z.string().trim().min(1).max(512),
  languageCode: z.string().trim().min(2).max(15).optional(),
  bodyParams: z.array(param).max(10).optional(),
});
const logQuery = z.object({
  ruleId: z.string().max(40).optional(),
  status: z.enum(["SENT", "SKIPPED", "FAILED"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

router.get("/recipes", (_req, res) => {
  res.json({ success: true, data: RECIPES });
});

router.get("/settings", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getReminderSettings(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/settings", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = settingsSchema.parse(req.body);
    const before = await getReminderSettings(req.tenantId!);
    const after = await updateReminderSettings(req.tenantId!, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ReminderSettings", oldValues: before, newValues: after, ...extractRequestMeta(req) });
    res.json({ success: true, data: after });
  } catch (err) {
    next(err);
  }
});

router.get("/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listReminderRules(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.post("/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = ruleSchema.parse(req.body);
    const rule = await createReminderRule(req.tenantId!, { ...body, kind: body.kind as never });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "ReminderRule", resourceId: rule.id, newValues: rule, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
});

router.patch("/rules/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = ruleSchema.partial().parse(req.body);
    const rule = await updateReminderRule(req.tenantId!, req.params.id, { ...body, kind: body.kind as never });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ReminderRule", resourceId: rule.id, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: rule });
  } catch (err) {
    next(err);
  }
});

router.delete("/rules/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!(await deleteReminderRule(req.tenantId!, req.params.id))) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Reminder not found.");
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "ReminderRule", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.get("/log", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = logQuery.parse(req.query);
    res.json({ success: true, data: await listReminderLog(req.tenantId!, q) });
  } catch (err) {
    next(err);
  }
});

// "Already paid" claims (ADR-090): list, then confirm or mark not received.
const claimQuery = z.object({ status: z.enum(CLAIM_STATUSES).optional() });

router.get("/claims", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = claimQuery.parse(req.query);
    res.json({ success: true, data: await listPaymentClaims(req.tenantId!, q.status) });
  } catch (err) {
    next(err);
  }
});

for (const [path, outcome] of [["confirm", "paid"], ["reject", "not_received"]] as const) {
  router.post(`/claims/:id/${path}`, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { before, after } = await resolvePaymentClaim(req.tenantId!, req.params.id, req.userId!, outcome);
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ReminderPaymentClaim", resourceId: req.params.id,
        oldValues: before, newValues: after, ...extractRequestMeta(req),
      });
      res.json({ success: true, data: after });
    } catch (err) {
      next(err);
    }
  });
}

export default router;
