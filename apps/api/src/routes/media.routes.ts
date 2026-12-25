// ============================================================================
// Media (chatbot-builder Image/Video/Document/Audio nodes).
//
// POST /upload  — authenticated. The raw file bytes are the request body
//   (Content-Type = the file's MIME; bypasses the global JSON parser), with
//   ?kind= and ?fileName= in the query. Validated against Meta's media policy
//   (@nexaflow/shared) then stored (disk now, S3-swap-ready).
// GET  /file/:tenantId/:fileName — PUBLIC serve. The id is random, so the URL
//   itself is the unguessable link (the form Meta would fetch as `link`).
// ============================================================================

import express, { Router, Response, NextFunction } from "express";
import sharp from "sharp";
import { prisma } from "@nexaflow/db";
import { z } from "zod";
import {
  ApiError,
  ErrorCodes,
  Permissions,
  validateMediaUpload,
  type WaMediaKind,
} from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  contentTypeForExt,
  extForContentType,
  extFromName,
  readMedia,
  storeMedia,
} from "../lib/mediaStorage";
import { matchesMediaType } from "../lib/mediaSignature";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { storeChatUpload } from "../services/chatMediaStorage.service";
import { DELETED_MEDIA, deletedMediaIds, deleteMediaFile, listMediaLibrary } from "../services/mediaLibrary.service";
import { assertTemplateMediaUpload } from "../services/templateMedia.service";
import { canUseNativeGifTemplates } from "../services/whatsapp/metaMarketingMessages";

const router = Router();

const KINDS = ["image", "video", "audio", "document", "sticker"] as const;
const flowMediaKind = z.enum(KINDS);
const flowMediaMetadata = z.object({
  kind: flowMediaKind,
  url: z.string().max(2048),
  fileName: z.string().min(1).max(180),
  mimeType: z.string().min(1).max(120),
  sizeBytes: z.number().int().positive(),
});

function publicAssetUrl(value: string, tenantId: string): boolean {
  if (value.startsWith(`/api/v1/media/file/${tenantId}/`)) {
    return /^[a-zA-Z0-9_-]+\.[a-z0-9]{1,8}$/.test(value.slice(`/api/v1/media/file/${tenantId}/`.length));
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

// Flow uploads with a complete audit entry are available for reuse. Older
// records without a URL are skipped instead of guessing their storage location.
router.get("/flow-library", requireAuth, requireTenantScope, requirePermission(Permissions.FLOW_PUBLISH), requireFeature("flows"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const kind = flowMediaKind.parse(req.query.kind);
      const tenantId = req.tenantId!;
      const rows = await prisma.auditLog.findMany({
        where: { tenantId, action: "CREATE", resource: "FlowMedia", resourceId: { not: null }, newValues: { contains: `"kind":"${kind}"` } },
        select: { resourceId: true, newValues: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      });
      const deleted = await deletedMediaIds(tenantId, rows.map((row) => row.resourceId!));
      const data = rows.filter((row) => !deleted.has(row.resourceId)).flatMap(({ resourceId, newValues, createdAt }) => {
        try {
          const metadata = flowMediaMetadata.safeParse(JSON.parse(newValues ?? "null"));
          if (!resourceId || !metadata.success || metadata.data.kind !== kind || !publicAssetUrl(metadata.data.url, tenantId)) return [];
          if (validateMediaUpload(kind, metadata.data.mimeType, metadata.data.sizeBytes).length) return [];
          return [{ id: resourceId, ...metadata.data, createdAt }];
        } catch {
          return [];
        }
      }).slice(0, 50);
      res.set("Cache-Control", "private, no-store").json({ success: true, data });
    } catch (error) {
      next(error);
    }
  });

const libraryQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(15).default(15),
  kind: z.enum(["image", "video", "audio", "document"]).optional(),
  search: z.string().trim().max(80).optional(),
});

router.get("/library", requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = libraryQuery.parse(req.query);
      const data = await listMediaLibrary(req.tenantId!, query);
      res.set("Cache-Control", "private, no-store").json({ success: true, data });
    } catch (error) { next(error); }
  });

router.delete("/library/:id", requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { id, ...oldValues } = await deleteMediaFile(req.tenantId!, String(req.params.id));
      await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: DELETED_MEDIA, resourceId: id, oldValues, ...extractRequestMeta(req) });
      res.json({ success: true, data: { id } });
    } catch (error) { next(error); }
  });

// Public serve route (random file id = unguessable link).
router.get("/file/:tenantId/:fileName", async (req, res: Response) => {
  try {
    const buf = await readMedia({ tenantId: req.params.tenantId, fileName: req.params.fileName });
    res.setHeader("Content-Type", contentTypeForExt(extFromName(req.params.fileName)));
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.send(buf);
  } catch {
    res.status(404).json({ success: false, error: "Media not found." });
  }
});

const readBody = express.raw({ type: () => true, limit: "20mb" });
// Checked before the file is read, so one workspace cannot fill the disk or memory.
const uploadLimiter = redisRateLimit({ name: "media-upload", windowMs: 60 * 60 * 1000, max: 300, key: (req) => (req as RequestWithAuth).tenantId! });
const parseMedia = [uploadLimiter, readBody];

async function uploadPublishingImage(req: RequestWithAuth, res: Response, next: NextFunction) {
  try {
    const adCreative = req.path === "/ad-creative-upload";
    const mimeType = (req.headers["content-type"] ?? "").split(";")[0].trim();
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const errors = validateMediaUpload("image", mimeType, bytes.length);
    if (errors.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, errors.join(" "));
    let buffer: Buffer;
    try {
      const image = sharp(bytes, { limitInputPixels: 16e6, failOn: "error" });
      const { format } = await image.metadata();
      if (`image/${format}` !== mimeType) throw new Error("Image format mismatch.");
      // Instagram photo publishing requires JPEG. Normalize both upload types.
      const edge = adCreative ? 1800 : 1440;
      buffer = await image.rotate().resize(edge, edge, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    } catch {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a readable JPEG or PNG image with at most 16 megapixels.");
    }
    const stored = !adCreative && req.query.target === "linkedin"
      ? await storeMedia({ tenantId: req.tenantId!, ext: "jpg", buffer, privateSocial: true })
      : await storeChatUpload({ tenantId: req.tenantId!, ext: "jpg", buffer, mimeType: "image/jpeg" });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: adCreative ? "AdCreativeMedia" : "SocialMedia",
      resourceId: stored.id, newValues: { url: stored.url, mimeType: "image/jpeg", sizeBytes: stored.sizeBytes }, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: { ...stored, mimeType: "image/jpeg", kind: "image" } });
  } catch (error) {
    next(error);
  }
}

async function uploadPublishingVideo(req: RequestWithAuth, res: Response, next: NextFunction) {
  try {
    const mimeType = (req.headers["content-type"] ?? "").split(";")[0].trim();
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    assertTemplateMediaUpload("video", mimeType, buffer);
    if (req.query.target === "linkedin" && buffer.length < 75_000) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a LinkedIn MP4 from 75 KB to 16 MB.");
    const asset = { tenantId: req.tenantId!, ext: "mp4", buffer };
    const stored = req.query.target === "youtube" ? await storeMedia({ ...asset, privateVideo: true })
      : req.query.target === "linkedin" ? await storeMedia({ ...asset, privateSocial: true }) : await storeChatUpload({ ...asset, mimeType });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "SocialMedia",
      resourceId: stored.id, newValues: { kind: "video", url: stored.url, mimeType, sizeBytes: stored.sizeBytes }, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: { ...stored, mimeType, kind: "video" } });
  } catch (error) {
    next(error);
  }
}

async function uploadMedia(req: RequestWithAuth, res: Response, next: NextFunction) {
  try {
    const kind = String(req.query.kind ?? "");
    const fileName = String(req.query.fileName ?? "file");
    const mimeType = (req.headers["content-type"] ?? "application/octet-stream").split(";")[0].trim();
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const templateUpload = req.path === "/template-upload";
    const catalogUpload = req.path === "/catalog-upload";
    if (catalogUpload && kind !== "image") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a product image.");
    const emailUpload = req.path === "/email-upload";
    if (emailUpload && kind !== "image") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an email image.");
    const campaignUpload = req.path === "/campaign-upload";
    if (campaignUpload && kind !== "gif") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an MP4 for a campaign GIF header.");
    if (templateUpload || campaignUpload) {
      assertTemplateMediaUpload(kind, mimeType, buffer);
    } else {
      if (!flowMediaKind.safeParse(kind).success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Invalid media kind "${kind}".`);
      const violations = validateMediaUpload(kind as WaMediaKind, mimeType, buffer.length);
      if (violations.length > 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, violations.join(" "));
      if (!matchesMediaType(mimeType, buffer)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The file contents do not match the selected format.");
    }
    if (campaignUpload && !await canUseNativeGifTemplates(req.tenantId!)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A GIF header needs an eligible WhatsApp number connected to Meta Marketing Messages.");
    }
    const stored = await storeChatUpload({ tenantId: req.tenantId!, ext: extForContentType(mimeType, fileName), buffer, mimeType });
    const resource = templateUpload ? "TemplateMedia" : campaignUpload ? "CampaignMedia" : emailUpload ? "EmailMedia"
      : catalogUpload ? "ProductMedia" : req.path === "/flow-upload" ? "FlowMedia" : "ChatMedia";
    const displayFileName = fileName.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180); // eslint-disable-line no-control-regex -- control characters are matched on purpose
    const metadata = { url: stored.url, fileName: displayFileName || stored.fileName, mimeType };
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource, resourceId: stored.id, newValues: { kind, sizeBytes: stored.sizeBytes, ...metadata }, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: { ...stored, mimeType, kind } });
  } catch (err) {
    next(err);
  }
}

router.post("/upload", requireAuth, requireTenantScope, requirePermission(Permissions.CONVERSATION_REPLY), parseMedia, uploadMedia);
router.post("/catalog-upload", requireAuth, requireTenantScope, requirePermission(Permissions.COMMERCE_MANAGE), parseMedia, uploadMedia);
router.post("/email-upload", requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE), parseMedia, uploadMedia);
router.post("/flow-upload", requireAuth, requireTenantScope, requirePermission(Permissions.FLOW_PUBLISH), requireFeature("flows"), parseMedia, uploadMedia);
router.post("/template-upload", requireAuth, requireTenantScope, requirePermission(Permissions.TEMPLATE_SUBMIT), parseMedia, uploadMedia);
router.post("/campaign-upload", requireAuth, requireTenantScope, requirePermission(Permissions.CAMPAIGN_CREATE), parseMedia, uploadMedia);
router.post("/social-upload", requireAuth, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE), parseMedia, uploadPublishingImage);
router.post("/social-video-upload", requireAuth, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE), parseMedia, uploadPublishingVideo);
router.get("/social-private/:tenantId/:fileName", requireAuth, requireTenantScope, requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      if (req.params.tenantId !== req.tenantId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jpg$/i.test(String(req.params.fileName))) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Image not found.");
      }
      const bytes = await readMedia({ tenantId: req.tenantId!, fileName: String(req.params.fileName), privateSocial: true, maxBytes: 5 * 1024 * 1024 })
        .catch(() => { throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Image not found."); });
      res.set("Cache-Control", "private, no-store").set("X-Content-Type-Options", "nosniff").type("image/jpeg").send(bytes);
    } catch (error) { next(error); }
  });
router.post("/ad-creative-upload", requireAuth, requireTenantScope, requireFeature("adsIntegration"), requirePermission(Permissions.META_ADS_MANAGE),
  (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (req.impersonating || req.actorUserId) {
      return next(new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Use your own workspace account to edit advertising plans."));
    }
    next();
  }, parseMedia, uploadPublishingImage);

export default router;
