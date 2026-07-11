// ============================================================================
// SuperAdmin "Object Storage — S3/R2 Configuration". GET returns the safe
// config (no raw secret); PUT upserts it. The secret access key is encrypted by
// the service; only enable/hasSecret/usable flags are audited. SUPER_ADMIN only.
// Powers branded GMB post image hosting without touching env vars.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import {
  getSafeObjectStorageConfig,
  saveObjectStorageConfig,
} from "../services/objectStorageConfig.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

const saveSchema = z.object({
  bucket: z.string().trim().max(200).optional(),
  region: z.string().trim().max(64).optional(),
  endpoint: z.string().trim().max(500).nullable().optional(),
  publicBaseUrl: z.string().trim().max(500).optional(),
  forcePathStyle: z.boolean().optional(),
  accessKeyId: z.string().trim().max(200).optional(),
  secretAccessKey: z.string().trim().max(500).optional(),
  enabled: z.boolean().optional(),
});

router.get("/", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getSafeObjectStorageConfig() });
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = saveSchema.parse(req.body ?? {});
    const config = await saveObjectStorageConfig(body, req.userId);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "ObjectStorageConfig",
      resourceId: "default",
      // Never log the secret — only whether one is set + the toggle/usable state.
      newValues: {
        enabled: config.enabled,
        hasSecret: config.hasSecret,
        usable: config.usable,
        bucketSet: Boolean(config.bucket),
      },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: config });
  } catch (err) {
    next(err);
  }
});

export default router;
