import { Router, type NextFunction, type Response } from "express";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  createTemplateStarter, listTemplateStarters, templateStarterCreateSchema,
  templateStarterIdSchema, templateStarterUpdateSchema, updateTemplateStarter,
} from "../services/templateStarter.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
const canManage = requirePlatformCapability(PlatformCapabilities.TENANT_MUTATE);

router.get("/", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "private, no-store").json({ success: true, data: await listTemplateStarters(false) });
  } catch (error) {
    next(error);
  }
});

router.post("/", canManage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const starter = await createTemplateStarter(templateStarterCreateSchema.parse(req.body), req.userId!);
    await logAudit({
      tenantId: null, userId: req.userId!, action: "CREATE", resource: "WhatsAppTemplateStarter", resourceId: starter.id,
      newValues: { name: starter.name, language: starter.language, published: starter.published }, ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: starter });
  } catch (error) {
    next(error);
  }
});

router.patch("/:id", canManage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const patch = templateStarterUpdateSchema.parse(req.body);
    const starter = await updateTemplateStarter(templateStarterIdSchema.parse(req.params.id), patch, req.userId!);
    await logAudit({
      tenantId: null, userId: req.userId!, action: "UPDATE", resource: "WhatsAppTemplateStarter", resourceId: starter.id,
      newValues: { fields: Object.keys(patch), name: starter.name, language: starter.language, published: starter.published }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: starter });
  } catch (error) {
    next(error);
  }
});

export default router;
