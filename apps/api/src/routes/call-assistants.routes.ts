// ============================================================================
// AI Call Assistants — voice-agent configuration. Gated by CALL_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  ASSISTANT_STATUSES,
  ASSISTANT_TOOLS,
  VOICE_PROVIDERS,
  createAssistant,
  deleteAssistant,
  getAssistant,
  getStats,
  listAssistants,
  setStatus,
  updateAssistant,
} from "../services/callAssistant.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.CALL_MANAGE));

const bodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120).nullable().optional(),
  greeting: z.string().trim().max(600).nullable().optional(),
  systemPrompt: z.string().trim().max(4000).nullable().optional(),
  model: z.string().trim().max(80).optional(),
  voiceProvider: z.enum(VOICE_PROVIDERS).optional(),
  voiceId: z.string().trim().max(120).nullable().optional(),
  tools: z.array(z.enum(ASSISTANT_TOOLS)).max(ASSISTANT_TOOLS.length).optional(),
  recordCalls: z.boolean().optional(),
  status: z.enum(ASSISTANT_STATUSES).optional(),
});
const updateBodySchema = bodySchema.partial();
const statusSchema = z.object({ status: z.enum(ASSISTANT_STATUSES) });

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listAssistants(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/stats", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getStats(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getAssistant(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await createAssistant(req.tenantId!, bodySchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await updateAssistant(req.tenantId!, req.params.id, updateBodySchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/status", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { status } = statusSchema.parse(req.body);
    res.json({ success: true, data: await setStatus(req.tenantId!, req.params.id, status) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteAssistant(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
