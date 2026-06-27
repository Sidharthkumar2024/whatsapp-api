// ============================================================================
// Instagram automation — account connection + keyword auto-reply rules.
// Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  IG_MATCH_TYPES,
  IG_REPLY_VIA,
  IG_TRIGGERS,
  createRule,
  deleteRule,
  disconnectAccount,
  getAccount,
  listRules,
  previewMatch,
  updateRule,
  upsertAccount,
} from "../services/instagram.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const accountSchema = z.object({
  username: z.string().trim().max(80).nullable().optional(),
  igUserId: z.string().trim().max(64).nullable().optional(),
  pageId: z.string().trim().max(64).nullable().optional(),
  accessToken: z.string().trim().max(400).nullable().optional(),
  connected: z.boolean().optional(),
});

const ruleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: z.enum(IG_TRIGGERS).optional(),
  replyVia: z.enum(IG_REPLY_VIA).optional(),
  matchType: z.enum(IG_MATCH_TYPES).optional(),
  keywords: z.array(z.string().max(60)).max(50).optional(),
  responseText: z.string().trim().min(1).max(2000),
  enabled: z.boolean().optional(),
  order: z.number().int().optional(),
});
const ruleUpdateSchema = ruleSchema.partial();
const testSchema = z.object({
  text: z.string().max(2000),
  trigger: z.enum(IG_TRIGGERS),
});

router.get("/account", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getAccount(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/account", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await upsertAccount(req.tenantId!, accountSchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.post("/account/disconnect", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await disconnectAccount(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listRules(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.post("/rules", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await createRule(req.tenantId!, ruleSchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.patch("/rules/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await updateRule(req.tenantId!, req.params.id, ruleUpdateSchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.delete("/rules/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteRule(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post("/rules/test", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { text, trigger } = testSchema.parse(req.body);
    res.json({ success: true, data: await previewMatch(req.tenantId!, text, trigger) });
  } catch (err) {
    next(err);
  }
});

export default router;
