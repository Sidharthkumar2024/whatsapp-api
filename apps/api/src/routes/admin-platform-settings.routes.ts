import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getPlatformSettingsView,
  updatePlatformSettings,
} from "../services/platformSettings.service";

// Platform settings (T-050). SuperAdmin-only: the platform domain + Meta
// app-level credentials, so a fresh install is configured from the panel.
// The Meta app secret is write-only (never returned).

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

const updateSchema = z
  .object({
    webUrl: z.string().url().max(300).nullable().optional(),
    apiUrl: z.string().url().max(300).nullable().optional(),
    metaAppId: z.string().trim().max(120).nullable().optional(),
    metaConfigId: z.string().trim().max(120).nullable().optional(),
    metaWebhookVerifyToken: z.string().trim().max(200).nullable().optional(),
    metaAppSecret: z.string().trim().min(8).max(500).nullable().optional(),
    clearMetaAppSecret: z.boolean().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, {
    message: "PUT body must include at least one field.",
  });

router.get("/", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getPlatformSettingsView() });
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const data = await updatePlatformSettings(body);
    // AuditLog is tenant-scoped; attribute to the super-admin's tenant when
    // present (never log the secret value — only which fields changed).
    if (req.tenantId) {
      await logAudit({
        tenantId: req.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformSetting",
        resourceId: "platform",
        newValues: { fields: Object.keys(body).filter((k) => k !== "metaAppSecret") },
        ...extractRequestMeta(req),
      });
    }
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
