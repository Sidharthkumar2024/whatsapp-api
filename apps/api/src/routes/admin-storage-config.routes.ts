// ============================================================================
// SuperAdmin "Object Storage — S3/R2 Configuration". GET returns the safe
// config (no raw secret); PUT upserts it. The secret access key is encrypted by
// the service; only enable/hasSecret/usable flags are audited. SUPER_ADMIN only.
// Powers public media/image hosting without touching env vars.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import { mediaUsageByTenant } from "../lib/mediaStorage";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import {
  getSafeObjectStorageConfig,
  saveObjectStorageConfig,
} from "../services/objectStorageConfig.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { getChatMediaProvider, saveChatMediaProvider } from "../services/chatMediaStorage.service";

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

// GET /usage — disk space per workspace. Files in S3/R2/Cloudinary are not counted.
router.get("/usage", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const usage = await mediaUsageByTenant();
    const top = usage.slice(0, 50);
    const tenants = await prisma.tenant.findMany({ where: { id: { in: top.map((row) => row.tenantId) } }, select: { id: true, name: true } });
    const byId = new Map(tenants.map((tenant) => [tenant.id, tenant.name]));
    res.json({ success: true, data: {
      files: usage.reduce((sum, row) => sum + row.files, 0), bytes: usage.reduce((sum, row) => sum + row.bytes, 0), workspaces: usage.length,
      top: top.map((row) => ({ ...row, name: byId.get(row.tenantId) ?? "Deleted workspace" })),
    } });
  } catch (err) { next(err); }
});

router.get("/chat-media", async (_req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await getChatMediaProvider() });
  } catch (err) {
    next(err);
  }
});

const chatMediaSchema = z.object({
  provider: z.enum(["LOCAL", "S3", "R2", "CLOUDINARY"]),
  cloudName: z.string().trim().max(100).optional(),
  cloudinaryApiKey: z.string().trim().max(200).optional(),
  cloudinaryApiSecret: z.string().trim().max(500).optional(),
}).strict();

router.put("/chat-media", async (req: RequestWithAuth, res, next) => {
  try {
    const config = await saveChatMediaProvider(chatMediaSchema.parse(req.body), req.userId!);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ObjectStorageConfig", resourceId: "chat-upload-provider",
      newValues: { provider: config.provider, hasCloudinarySecret: config.hasCloudinarySecret }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: config });
  } catch (err) {
    next(err);
  }
});

export default router;
