// ============================================================================
// Social — multi-platform post scheduling. This slice covers connected accounts;
// posts + the publish worker land in following slices. Gated by SOCIAL_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { assertManualConnectAllowed } from "../lib/manualConnect";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { SOCIAL_PLATFORMS } from "../services/socialCore";
import { SOCIAL_POST_FORMATS } from "../services/socialPostCore";
import { youtubeOptionsSchema } from "../services/socialYouTubePost";
import {
  connectAccount,
  createPost,
  clonePost,
  getPost,
  deleteAccount,
  deletePost,
  listAccounts,
  listPosts,
  setAccountStatus,
  updatePost,
} from "../services/social.service";
import { publishPostNow } from "../services/socialPublish.service";
import { logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const connectSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORMS),
  handle: z.string().trim().min(1).max(120),
  externalId: z.string().trim().max(200).nullable().optional(),
  accessToken: z.string().trim().min(1).max(4096).nullable().optional(),
});

const statusSchema = z.object({
  status: z.enum(["CONNECTED", "DISCONNECTED", "ERROR"]),
});

// Canonical platform list for the connect UI.
router.get("/platforms", requirePermission(Permissions.SOCIAL_MANAGE), (_req, res) => {
  res.json({ success: true, data: SOCIAL_PLATFORMS });
});

router.get(
  "/accounts",
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listAccounts(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/accounts", auditAfter("CREATE", "SocialAccount"),
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = connectSchema.parse(req.body);
      if (body.platform === "FACEBOOK" || body.platform === "INSTAGRAM") assertManualConnectAllowed();
      res.status(201).json({ success: true, data: await connectAccount(req.tenantId!, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/accounts/:id", auditAfter("UPDATE", "SocialAccount"),
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = statusSchema.parse(req.body);
      res.json({
        success: true,
        data: await setAccountStatus(req.tenantId!, req.params.id, body.status),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/accounts/:id", auditAfter("DELETE", "SocialAccount"),
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteAccount(req.tenantId!, req.params.id);
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

// ---- Posts -----------------------------------------------------------------

const postSchema = z.object({
  caption: z.string().trim().min(1).max(63206),
  title: z.string().trim().refine(title => [...title].length <= 120, "Enter a title of up to 120 characters.").nullable().optional(),
  format: z.enum(SOCIAL_POST_FORMATS).optional(),
  youtubeOptions: youtubeOptionsSchema.nullable().optional(),
  locationId: z.string().trim().regex(/^[1-9][0-9]{0,29}$/, "Enter a numeric Meta Place Page ID.").nullable().optional(),
  mediaUrls: z.array(z.string().trim().url()).max(10).optional(),
  targetAccountIds: z.array(z.string().cuid()).max(20).optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
});
const postUpdateSchema = postSchema.partial().extend({ expectedUpdatedAt: z.string().datetime().optional() });

router.get("/posts/:id", requirePermission(Permissions.SOCIAL_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try { res.json({ success: true, data: await getPost(req.tenantId!, req.params.id) }); }
  catch (error) { next(error); }
});

router.post("/posts/:id/clone", requirePermission(Permissions.SOCIAL_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await clonePost(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "SocialPost", resourceId: data.id, newValues: { clonedFrom: req.params.id, status: "DRAFT" } });
    res.status(201).json({ success: true, data });
  }
  catch (error) { next(error); }
});

router.get(
  "/posts",
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listPosts(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/posts", auditAfter("CREATE", "SocialPost"),
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = postSchema.parse(req.body);
      res.status(201).json({ success: true, data: await createPost(req.tenantId!, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/posts/:id",
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = postUpdateSchema.parse(req.body);
      const data = await updatePost(req.tenantId!, req.params.id, body);
      await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "SocialPost", resourceId: req.params.id, newValues: { status: data.status, scheduledAt: data.scheduledAt } });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/posts/:id", auditAfter("DELETE", "SocialPost"),
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deletePost(req.tenantId!, req.params.id);
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

// Publish now — dispatch immediately rather than waiting for the schedule.
router.post(
  "/posts/:id/publish", auditAfter("UPDATE", "SocialPost"),
  requirePermission(Permissions.SOCIAL_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await publishPostNow(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
