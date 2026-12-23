// ============================================================================
// Chatbot — the simple keyword/AI auto-reply manager over ChatbotFlow. Distinct
// from /flows (advanced visual builder) and /whatsapp-forms (Meta Flows). Gated
// by FLOW_PUBLISH (same capability as the flow builder, since it's the same model).
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  createKeywordBot,
  deleteBot,
  getBot,
  listBots,
  updateBot,
} from "../services/chatbot.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

function audit(req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", resourceId: string, newValues?: Record<string, unknown>) {
  return logAudit({
    tenantId: req.tenantId!, userId: req.actorUserId ?? req.userId!, action, resource: "ChatbotFlow", resourceId, newValues, ...extractRequestMeta(req),
  });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  keywords: z.union([z.string(), z.array(z.string())]).optional(),
  reply: z.string().trim().min(1).max(4096),
  aiIntentEnabled: z.boolean().optional(),
  fallbackMessage: z.string().trim().max(1000).nullable().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  keywords: z.union([z.string(), z.array(z.string())]).optional(),
  reply: z.string().trim().min(1).max(4096).optional(),
  isActive: z.boolean().optional(),
  isPublished: z.boolean().optional(),
  aiIntentEnabled: z.boolean().optional(),
  fallbackMessage: z.string().trim().max(1000).nullable().optional(),
});

router.get(
  "/",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listBots(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getBot(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const bot = await createKeywordBot(req.tenantId!, body);
      await audit(req, "CREATE", bot.id, { name: bot.name, keywords: bot.triggerKeywords });
      res.status(201).json({ success: true, data: bot });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const bot = await updateBot(req.tenantId!, req.params.id, body, req.actorUserId ?? req.userId);
      await audit(req, "UPDATE", bot.id, { changed: Object.keys(body), isActive: bot.isActive, isPublished: bot.isPublished });
      res.json({ success: true, data: bot });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteBot(req.tenantId!, req.params.id);
      await audit(req, "DELETE", req.params.id);
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
