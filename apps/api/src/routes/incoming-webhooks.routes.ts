// Incoming webhooks → WhatsApp template (ADR-082). Same guards as the other
// integrations: feature "integrations" + INTEGRATION_MANAGE.
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requireFeature } from "../services/features.service";
import { requirePermission } from "../middleware/rbac";
import {
  createIncomingWebhook,
  deleteIncomingWebhook,
  listIncomingWebhookEvents,
  listIncomingWebhooks,
  rotateIncomingWebhookToken,
  updateIncomingWebhook,
} from "../services/incomingWebhook.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getApiUrl } from "../services/platformSettings.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE));

const apiBase = async () => (await getApiUrl()).replace(/\/+$/, "");

const inputSchema = z.object({
  label: z.string().trim().min(1).max(120),
  templateId: z.string().min(1).max(64),
  phonePath: z.string().trim().min(1).max(120),
  namePath: z.string().trim().max(120).nullable().optional(),
  paramPaths: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  idPath: z.string().trim().max(120).nullable().optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listIncomingWebhooks(req.tenantId!, await apiBase()) });
  } catch (err) { next(err); }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = inputSchema.parse(req.body);
    const created = await createIncomingWebhook(req.tenantId!, req.userId!, body, await apiBase());
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "IncomingWebhook", resourceId: created.webhook.id, newValues: { label: body.label, templateId: body.templateId }, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: created });
  } catch (err) { next(err); }
});

router.put("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = inputSchema.extend({ enabled: z.boolean().optional() }).parse(req.body);
    const updated = await updateIncomingWebhook(req.tenantId!, req.params.id, body, await apiBase());
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "IncomingWebhook", resourceId: updated.id, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
});

router.post("/:id/token", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const out = await rotateIncomingWebhookToken(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "IncomingWebhook", resourceId: req.params.id, newValues: { tokenRotated: true }, ...extractRequestMeta(req) });
    res.json({ success: true, data: out });
  } catch (err) { next(err); }
});

router.get("/:id/events", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listIncomingWebhookEvents(req.tenantId!, req.params.id) });
  } catch (err) { next(err); }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteIncomingWebhook(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "IncomingWebhook", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) { next(err); }
});

export default router;
