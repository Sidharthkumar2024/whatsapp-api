import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  type RequestWithAuth,
} from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { authService } from "../services/auth.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  assertCanAccessSupportTenant,
  canStartPinSupportAccess,
  consumeSupportAccessPin,
  getSupportAccessPinStatus,
  issueSupportAccessPin,
  revokeSupportAccessPin,
} from "../services/supportAccess.service";

const router = Router();
router.use(requireAuth);

const tenantPinMiddlewares = [
  requireTenantScope,
  requireRole(UserRole.BUSINESS_ADMIN),
] as const;

router.get(
  "/pin",
  ...tenantPinMiddlewares,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const data = await getSupportAccessPinStatus(req.tenantId!);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/pin",
  ...tenantPinMiddlewares,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const data = await issueSupportAccessPin({
        tenantId: req.tenantId!,
        issuedByUserId: req.userId!,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "SupportAccessPin",
        newValues: {
          expiresAt: data.expiresAt,
          maxAttempts: data.maxAttempts,
          pinReturnedOnce: true,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/pin",
  ...tenantPinMiddlewares,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const revoked = await revokeSupportAccessPin(req.tenantId!);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "SupportAccessPin",
        newValues: { revoked },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { revoked } });
    } catch (error) {
      next(error);
    }
  },
);

const verifySchema = z.object({
  targetTenantId: z.string().min(1),
  pin: z.string().regex(/^\d{6}$/, "Enter the six-digit customer PIN."),
  reason: z.string().trim().min(3).max(280),
});

router.post(
  "/verify",
  requireRole(UserRole.SUPER_ADMIN, UserRole.WHITE_LABEL_ADMIN),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = verifySchema.parse(req.body);
      if (!canStartPinSupportAccess(req.userRole)) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "Support access is not permitted.",
        );
      }

      const targetTenant = await prisma.tenant.findFirst({
        where: {
          id: body.targetTenantId,
          type: "BUSINESS",
          status: "ACTIVE",
        },
        select: { id: true, name: true, parentTenantId: true },
      });
      if (!targetTenant) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "Active customer not found.",
        );
      }

      assertCanAccessSupportTenant({
        actorRole: req.userRole,
        actorTenantId: req.tenantId,
        targetParentTenantId: targetTenant.parentTenantId,
      });

      const target = await prisma.user.findFirst({
        where: {
          tenantId: targetTenant.id,
          role: UserRole.BUSINESS_ADMIN,
          status: "ACTIVE",
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true, name: true, role: true, authSessionVersion: true },
      });
      if (!target) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "No active business admin exists for this customer.",
        );
      }

      const consumed = await consumeSupportAccessPin({
        tenantId: targetTenant.id,
        pin: body.pin,
      });
      if (!consumed.ok) {
        await logAudit({
          tenantId: targetTenant.id,
          userId: req.userId!,
          action: "IMPERSONATE",
          resource: "SupportAccessPin",
          newValues: {
            phase: "verify_failed",
            actorRole: req.userRole,
            failureReason: consumed.reason,
          },
          ...extractRequestMeta(req),
        });
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "PIN is invalid, expired, locked, or already used. Ask the customer for a new PIN.",
        );
      }

      const accessToken = authService.generateImpersonationToken({
        actorUserId: req.userId!,
        actorRole: req.userRole!,
        actorAuthSessionVersion: req.authSessionVersion,
        targetUserId: target.id,
        targetAuthSessionVersion: target.authSessionVersion,
        targetRole: target.role as UserRole,
        targetTenantId: targetTenant.id,
        supportAccessGrantId: consumed.grantId,
        platformSessionId: req.platformSessionId,
      });

      await logAudit({
        tenantId: targetTenant.id,
        userId: req.userId!,
        action: "IMPERSONATE",
        resource: "SupportAccessPin",
        resourceId: consumed.grantId,
        newValues: {
          phase: "start",
          method: "CUSTOMER_PIN",
          reason: body.reason,
          actorRole: req.userRole,
          issuedByUserId: consumed.issuedByUserId,
          targetUserId: target.id,
        },
        ...extractRequestMeta(req),
      });

      res.json({
        success: true,
        data: {
          accessToken,
          expiresInSeconds: authService.accessTokenTtl,
          method: "CUSTOMER_PIN",
          target,
          tenant: { id: targetTenant.id, name: targetTenant.name },
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
