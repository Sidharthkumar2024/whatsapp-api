// ============================================================================
// Chat Widgets — embeddable WhatsApp button. Public widget.js/config (served by
// id, embedded on any site) + tenant-scoped CRUD gated by TEAM_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  buildWidgetJs,
  createWidget,
  deleteWidget,
  getPublicWidget,
  getWidget,
  listWidgets,
  updateWidget,
} from "../services/chatWidget.service";

const router = Router();

// --- PUBLIC (embedded on tenant websites; no auth) ---
router.get("/:id/widget.js", async (req, res: Response, next: NextFunction) => {
  try {
    const widget = await getPublicWidget(req.params.id);
    res.type("application/javascript").set("Cache-Control", "public, max-age=300");
    res.send(widget ? buildWidgetJs(widget) : "/* chat widget not found or disabled */");
  } catch (err) {
    next(err);
  }
});

router.get("/:id/config", async (req, res: Response, next: NextFunction) => {
  try {
    const widget = await getPublicWidget(req.params.id);
    if (!widget) {
      res.status(404).json({ success: false, error: "Not found" });
      return;
    }
    res.json({ success: true, data: widget });
  } catch (err) {
    next(err);
  }
});

// --- GATED (tenant-scoped CRUD) ---
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const bodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  phoneNumber: z.string().trim().min(5).max(20),
  prefilledMessage: z.string().trim().max(1000).nullable().optional(),
  welcomeMessage: z.string().trim().max(200).nullable().optional(),
  greetingDelay: z.union([z.literal(0), z.literal(5), z.literal(15), z.literal(30)]).optional(),
  buttonShape: z.enum(["pill", "circle"]).optional(),
  buttonLabel: z.string().trim().max(40).optional(),
  color: z.string().trim().max(9).optional(),
  position: z.enum(["right", "left"]).optional(),
  enabled: z.boolean().optional(),
  askConsent: z.boolean().optional(),
  consentText: z.string().trim().max(120).nullable().optional(),
});
const updateBodySchema = bodySchema.partial();

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listWidgets(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getWidget(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/", auditAfter("CREATE", "ChatWidget"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = bodySchema.parse(req.body);
    res.status(201).json({ success: true, data: await createWidget(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", auditAfter("UPDATE", "ChatWidget"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateBodySchema.parse(req.body);
    res.json({ success: true, data: await updateWidget(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", auditAfter("DELETE", "ChatWidget"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteWidget(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
