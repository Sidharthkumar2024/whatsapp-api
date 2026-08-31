// ============================================================================
// Platform staff (SuperAdmin → Platform admins) — platform-operator lifecycle.
// SUPER_ADMIN invites/suspends/reactivates other platform administrators.
// Platform admins are SUPER_ADMIN users in the platform tenant, so requests are
// scoped to the acting admin's tenant (req.tenantId) and audited against it.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions, PlatformRole, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import {
  invitePlatformStaff,
  listPlatformStaff,
  resendPlatformStaffInvite,
  updatePlatformStaff,
  updatePlatformStaffPolicy,
} from "../services/platformStaff.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(
  requireAuth,
  // Platform admins belong to the platform tenant; this guarantees req.tenantId.
  requireTenantScope,
  requireRole(UserRole.SUPER_ADMIN),
  requirePermission(Permissions.PLATFORM_STAFF_MANAGE),
);

const inviteSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(120),
  platformRole: z.nativeEnum(PlatformRole).default(PlatformRole.SUPPORT),
});

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    platformRole: z.nativeEnum(PlatformRole).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one field is required.",
  });

const policySchema = z.object({
  maxSeats: z.number().int().min(1).max(250),
});

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({
        success: true,
        data: await listPlatformStaff(req.tenantId!),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/invite",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = inviteSchema.parse(req.body);
      const staff = await invitePlatformStaff({
        tenantId: req.tenantId!,
        input: body,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "PlatformStaff",
        resourceId: staff.id,
        newValues: {
          email: staff.email,
          platformRole: staff.platformRole,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: staff });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/policy",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = policySchema.parse(req.body);
      const seatPolicy = await updatePlatformStaffPolicy({
        tenantId: req.tenantId!,
        maxSeats: body.maxSeats,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformStaffPolicy",
        resourceId: req.tenantId!,
        newValues: seatPolicy,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: seatPolicy });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const staff = await updatePlatformStaff({
        tenantId: req.tenantId!,
        actorUserId: req.userId!,
        staffId: req.params.id,
        input: body,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformStaff",
        resourceId: staff.id,
        newValues: {
          name: body.name,
          status: body.status,
          platformRole: body.platformRole,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: staff });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/resend-invite",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await resendPlatformStaffInvite({
        tenantId: req.tenantId!,
        staffId: req.params.id,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformStaffInvite",
        resourceId: req.params.id,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { resent: true } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
