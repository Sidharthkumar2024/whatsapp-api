// ============================================================================
// Per-user feature control (user-wise feature control by admin).
//
//   GET   /api/v1/user-features/:userId   — tenant flags + this user's
//                                           overrides + effective state
//   PATCH /api/v1/user-features/:userId   — block / restore a feature
//
// Guarded by TEAM_MANAGE (BUSINESS_ADMIN and TEAM_LEAD manage their own
// tenant's users; SUPER_ADMIN can manage any). Overrides only restrict —
// they never grant a feature the tenant's plan doesn't include.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  ALL_FEATURES,
  FEATURE_LABELS,
  getTenantFeatures,
  getUserFeatureOverrides,
  getUserFeatures,
  setUserFeatureOverride,
  type FeatureKey,
} from "../services/features.service";

const router = Router();
router.use(requireAuth, requirePermission(Permissions.TEAM_MANAGE));

/** Resolve the target user, enforcing tenant scope for non-super-admins. */
async function findScopedUser(req: RequestWithAuth, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, tenantId: true, name: true, email: true, role: true },
  });
  if (!user || !user.tenantId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  }
  if (req.userRole !== UserRole.SUPER_ADMIN && user.tenantId !== req.tenantId) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "You can only manage users in your own account.",
    );
  }
  return user as typeof user & { tenantId: string };
}

router.get(
  "/:userId",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const user = await findScopedUser(req, req.params.userId);
      const [tenantFlags, overrides, effective] = await Promise.all([
        getTenantFeatures(user.tenantId),
        getUserFeatureOverrides(user.tenantId, user.id),
        getUserFeatures(user.tenantId, user.id),
      ]);

      res.json({
        success: true,
        data: {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
          },
          features: ALL_FEATURES.filter((key) => key !== "metaPreview").map((key) => {
            const override = overrides.find((o) => o.featureKey === key);
            return {
              key,
              label: FEATURE_LABELS[key],
              tenantEnabled: tenantFlags[key],
              blocked: Boolean(
                override &&
                  override.enabled === false &&
                  (!override.expiresAt ||
                    override.expiresAt.getTime() > Date.now()),
              ),
              reason: override?.reason ?? null,
              expiresAt: override?.expiresAt ?? null,
              effective: effective[key],
            };
          }),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const patchSchema = z.object({
  featureKey: z.enum(ALL_FEATURES as [FeatureKey, ...FeatureKey[]]),
  /** false = block for this user; true/null = inherit tenant setting. */
  enabled: z.boolean().nullable(),
  reason: z.string().trim().max(300).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

router.patch(
  "/:userId",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = patchSchema.parse(req.body);
      const user = await findScopedUser(req, req.params.userId);

      // An admin can't lock themselves out of the control surface, and
      // blocking a BUSINESS_ADMIN's features is the tenant toggle's job.
      if (user.id === req.userId) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "You cannot override features for your own account.",
        );
      }

      await setUserFeatureOverride({
        tenantId: user.tenantId,
        userId: user.id,
        featureKey: body.featureKey,
        enabled: body.enabled,
        reason: body.reason ?? null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        createdByUserId: req.userId,
      });

      await logAudit({
        tenantId: user.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "user_feature_override",
        resourceId: user.id,
        newValues: {
          featureKey: body.featureKey,
          enabled: body.enabled,
          reason: body.reason ?? null,
          expiresAt: body.expiresAt ?? null,
        },
        ...extractRequestMeta(req),
      });

      const effective = await getUserFeatures(user.tenantId, user.id);
      res.json({
        success: true,
        data: { featureKey: body.featureKey, effective: effective[body.featureKey] },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
