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
import {
  contentTypeForExt,
  extFromName,
  readMedia,
  storeMedia,
} from "../lib/mediaStorage";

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

router.post(
  "/upload",
  requireAuth,
  requireTenantScope,
  // Gated by CONVERSATION_REPLY so inbox agents (AGENT / TEAM_LEAD) can attach
  // media to a chat — the same capability that lets them reply at all.
  requirePermission(Permissions.CONVERSATION_REPLY),
  express.raw({ type: () => true, limit: "20mb" }),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const kind = String(req.query.kind ?? "");
      const fileName = String(req.query.fileName ?? "file");
      const mimeType = (req.headers["content-type"] ?? "application/octet-stream")
        .toString()
        .split(";")[0]
        .trim();
      if (!KINDS.includes(kind)) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Invalid media kind "${kind}".`);
      }
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const violations = validateMediaUpload(kind as WaMediaKind, mimeType, buffer.length);
      if (violations.length > 0) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, violations.join(" "));
      }
      const stored = await storeMedia({
        tenantId: req.tenantId!,
        ext: extFromName(fileName),
        buffer,
      });
      res.status(201).json({ success: true, data: { ...stored, mimeType, kind } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
