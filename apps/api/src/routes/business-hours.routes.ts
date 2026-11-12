// ============================================================================
// Business hours (Settings → Business Hours) — per-tenant config. GET returns
// the config plus a live openNow flag; PUT upserts. Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  getBusinessHours,
  isWithinBusinessHours,
  upsertBusinessHours,
} from "../services/businessHours.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");
const daySchema = z.object({
  open: z.boolean(),
  start: time,
  end: time,
  split: z.object({ start: time, end: time }).refine((r) => r.start < r.end, "Second shift must end after it starts").optional(),
});
const holidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  name: z.string().trim().max(60).optional(),
});

const putSchema = z.object({
  timezone: z.string().trim().min(1).max(64).optional(),
  enabled: z.boolean().optional(),
  schedule: z.array(daySchema).length(7).optional(),
  holidays: z.array(holidaySchema).max(100).optional(),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const config = await getBusinessHours(req.tenantId!);
    res.json({
      success: true,
      data: { ...config, openNow: isWithinBusinessHours(config, new Date()) },
    });
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = putSchema.parse(req.body);
    const config = await upsertBusinessHours(req.tenantId!, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "BusinessHours",
      newValues: config,
      ...extractRequestMeta(req),
    });
    res.json({
      success: true,
      data: { ...config, openNow: isWithinBusinessHours(config, new Date()) },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
