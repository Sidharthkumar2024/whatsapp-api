// ============================================================================
// SMS gateway — tenant-scoped config + send + log. Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  SMS_PROVIDERS,
  broadcastToSegment,
  getConfig,
  listMessages,
  sendSms,
  upsertConfig,
} from "../services/sms.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const configSchema = z.object({
  provider: z.enum(SMS_PROVIDERS).optional(),
  senderId: z.string().trim().max(40).nullable().optional(),
  apiKey: z.string().trim().max(200).nullable().optional(),
  apiSecret: z.string().trim().max(200).nullable().optional(),
  baseUrl: z.string().trim().url().max(300).nullable().optional(),
  enabled: z.boolean().optional(),
});

const sendSchema = z.object({
  to: z.string().trim().min(5).max(20),
  body: z.string().trim().min(1).max(1600),
});

const broadcastSchema = z.object({
  segmentId: z.string().min(1),
  body: z.string().trim().min(1).max(1600),
});

router.get("/config", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getConfig(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/config", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = configSchema.parse(req.body);
    res.json({ success: true, data: await upsertConfig(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.post("/send", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = sendSchema.parse(req.body);
    const msg = await sendSms({ tenantId: req.tenantId!, to: body.to, body: body.body });
    res.status(201).json({ success: true, data: msg });
  } catch (err) {
    next(err);
  }
});

router.post("/broadcast", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { segmentId, body } = broadcastSchema.parse(req.body);
    const result = await broadcastToSegment(req.tenantId!, segmentId, body);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get("/messages", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listMessages(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

export default router;
