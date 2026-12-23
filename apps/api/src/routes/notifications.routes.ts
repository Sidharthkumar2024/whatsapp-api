// ============================================================================
// In-app notifications — per-user feed. Every request is scoped to the caller
// (req.userId) within their tenant (req.tenantId); a user only ever sees or
// mutates their own notifications.
// ============================================================================

import { queryBoolean } from "../lib/queryBoolean";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadNotificationCount,
} from "../services/notification.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const listSchema = z.object({
  unreadOnly: queryBoolean().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const filter = listSchema.parse(req.query);
      res.json({
        success: true,
        data: await listNotifications(req.tenantId!, req.userId!, filter),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/unread-count",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const count = await unreadNotificationCount(req.tenantId!, req.userId!);
      res.json({ success: true, data: { count } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/read-all",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const updated = await markAllNotificationsRead(req.tenantId!, req.userId!);
      res.json({ success: true, data: { updated } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/read",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await markNotificationRead(req.tenantId!, req.userId!, req.params.id);
      res.json({ success: true, data: { read: true } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
