import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import { listPlatformAppKeys, removePlatformAppKeys, savePlatformAppKeys } from "../services/platformAppKeys.service";

// Developer app keys (ADR-162). Only the platform owner, from their own
// session, can see or change them. Secrets are write-only.
const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
router.use((req: RequestWithAuth, res: Response, next: NextFunction) => {
  if (req.impersonating || req.actorUserId || (req.platformRole ?? "OWNER") !== "OWNER") {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Only the platform owner can manage app keys."));
  }
  res.set("Cache-Control", "no-store");
  next();
});

const id = z.string().regex(/^[a-z-]{2,40}$/);
const body = z.object({ values: z.record(z.string().max(60), z.string().max(2000)) }).strict();
const actor = (req: RequestWithAuth) => ({ userId: req.userId!, ...extractRequestMeta(req) });

router.get("/", async (_req, res, next) => {
  try { res.json({ success: true, data: await listPlatformAppKeys() }); } catch (error) { next(error); }
});
router.put("/:id", async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await savePlatformAppKeys(id.parse(req.params.id), body.parse(req.body).values, actor(req)) });
  } catch (error) { next(error); }
});
router.delete("/:id", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await removePlatformAppKeys(id.parse(req.params.id), actor(req)) }); } catch (error) { next(error); }
});

export default router;
