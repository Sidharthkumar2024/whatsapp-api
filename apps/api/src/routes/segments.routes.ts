// ============================================================================
// Contact Segments — tenant-scoped audiences by lead source. Reads gated by
// CONTACT_READ, writes by CONTACT_CREATE, delete by CONTACT_DELETE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  LEAD_SOURCES,
  createSegment,
  deleteSegment,
  getSegment,
  getSourceAttribution,
  getSourceBreakdown,
  listSegments,
  updateSegment,
} from "../services/contactSegment.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const bodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).nullable().optional(),
  sources: z.array(z.string()).max(LEAD_SOURCES.length).optional(),
});
const updateBodySchema = bodySchema.partial();

// Canonical lead-source list for the segment builder UI.
router.get("/sources", requirePermission(Permissions.CONTACT_READ), (_req, res) => {
  res.json({ success: true, data: LEAD_SOURCES });
});

// Contacts grouped by lead source — a live snapshot of where leads come from.
router.get(
  "/sources/breakdown",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getSourceBreakdown(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

// Per-source conversion attribution — leads + wins + conversion rate by source.
router.get(
  "/sources/attribution",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getSourceAttribution(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listSegments(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getSegment(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/", auditAfter("CREATE", "ContactSegment"),
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = bodySchema.parse(req.body);
      res.status(201).json({ success: true, data: await createSegment(req.tenantId!, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id", auditAfter("UPDATE", "ContactSegment"),
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateBodySchema.parse(req.body);
      res.json({ success: true, data: await updateSegment(req.tenantId!, req.params.id, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id", auditAfter("DELETE", "ContactSegment"),
  requirePermission(Permissions.CONTACT_DELETE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteSegment(req.tenantId!, req.params.id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
