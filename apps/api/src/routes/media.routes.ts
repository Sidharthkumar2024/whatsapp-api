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
} from "../lib/mediaStorage";
import { storeChatUpload } from "../services/chatMediaStorage.service";
import { assertTemplateMediaUpload } from "../services/templateMedia.service";

const router = Router();

const KINDS: readonly string[] = ["image", "video", "audio", "document", "sticker"];

// Public serve route (random file id = unguessable link).
router.get("/file/:tenantId/:fileName", async (req, res: Response) => {
  try {
    const buf = await readMedia({ tenantId: req.params.tenantId, fileName: req.params.fileName });
    res.setHeader("Content-Type", contentTypeForExt(extFromName(req.params.fileName)));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.send(buf);
  } catch {
    res.status(404).json({ success: false, error: "Media not found." });
  }
});

const parseMedia = express.raw({ type: () => true, limit: "20mb" });

async function uploadMedia(req: RequestWithAuth, res: Response, next: NextFunction) {
  try {
    const kind = String(req.query.kind ?? "");
    const fileName = String(req.query.fileName ?? "file");
    const mimeType = (req.headers["content-type"] ?? "application/octet-stream").split(";")[0].trim();
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const templateUpload = req.path === "/template-upload";
    if (templateUpload) {
      assertTemplateMediaUpload(kind, mimeType, buffer);
    } else {
      if (!KINDS.includes(kind)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Invalid media kind "${kind}".`);
      const violations = validateMediaUpload(kind as WaMediaKind, mimeType, buffer.length);
      if (violations.length > 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, violations.join(" "));
    }
    const stored = await storeChatUpload({ tenantId: req.tenantId!, ext: extForContentType(mimeType, fileName), buffer, mimeType });
    if (templateUpload || req.path === "/flow-upload") {
      await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: templateUpload ? "TemplateMedia" : "FlowMedia", resourceId: stored.id, newValues: { kind, sizeBytes: stored.sizeBytes }, ...extractRequestMeta(req) });
    }
    res.status(201).json({ success: true, data: { ...stored, mimeType, kind } });
  } catch (err) {
    next(err);
  }
}

router.post("/upload", requireAuth, requireTenantScope, requirePermission(Permissions.CONVERSATION_REPLY), parseMedia, uploadMedia);
router.post("/flow-upload", requireAuth, requireTenantScope, requirePermission(Permissions.FLOW_PUBLISH), requireFeature("flows"), parseMedia, uploadMedia);
router.post("/template-upload", requireAuth, requireTenantScope, requirePermission(Permissions.TEMPLATE_SUBMIT), parseMedia, uploadMedia);

export default router;
