import crypto from "node:crypto";
import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import {
  PlatformOperationMode,
  PlatformOperationStatus,
  PlatformOperationType,
} from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import {
  RequestWithAuth,
  requireAuth,
  requireTenantScope,
} from "../middleware/auth";
import {
  PlatformCapabilities,
  requirePlatformCapability,
  requireRole,
} from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  applyPlatformOperationCallback,
  approvePlatformOperation,
  cancelPlatformOperation,
  createPlatformOperation,
  dispatchPlatformOperation,
  listPlatformOperations,
  verifyPlatformOperationSignature,
} from "../services/platformOperations.service";

const router = Router();
router.use(
  requireAuth,
  requireTenantScope,
  requireRole(UserRole.SUPER_ADMIN),
);

const createSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(160).optional(),
  type: z.nativeEnum(PlatformOperationType),
  mode: z.nativeEnum(PlatformOperationMode).default(PlatformOperationMode.DRY_RUN),
  environment: z.enum(["staging", "production"]),
  reason: z.string().trim().min(10).max(1000),
  targetVersion: z.string().trim().max(200).optional(),
  backupRef: z.string().trim().max(500).optional(),
  confirmation: z.string().trim().max(100).optional(),
});

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = z
        .object({
          status: z.nativeEnum(PlatformOperationStatus).optional(),
          take: z.coerce.number().int().min(1).max(250).optional(),
        })
        .parse(req.query);
      res.json({
        success: true,
        data: await listPlatformOperations({
          tenantId: req.tenantId!,
          ...query,
        }),
      });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/",
  requirePlatformCapability(PlatformCapabilities.OPERATIONS_MUTATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const headerKey = req.header("idempotency-key")?.trim();
      const operation = await createPlatformOperation({
        tenantId: req.tenantId!,
        requestedByUserId: req.userId!,
        ...body,
        idempotencyKey:
          body.idempotencyKey || headerKey || crypto.randomUUID(),
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "PlatformOperationRun",
        resourceId: operation.id,
        newValues: {
          type: operation.type,
          mode: operation.mode,
          environment: operation.environment,
          status: operation.status,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: operation });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/approve",
  requirePlatformCapability(PlatformCapabilities.OPERATIONS_MUTATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const operation = await approvePlatformOperation({
        tenantId: req.tenantId!,
        id: req.params.id,
        approvedByUserId: req.userId!,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformOperationApproval",
        resourceId: operation.id,
        newValues: {
          status: operation.status,
          approvedByUserId: operation.approvedByUserId,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: operation });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/dispatch",
  requirePlatformCapability(PlatformCapabilities.OPERATIONS_MUTATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const operation = await dispatchPlatformOperation({
        tenantId: req.tenantId!,
        id: req.params.id,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformOperationDispatch",
        resourceId: operation.id,
        newValues: {
          status: operation.status,
          externalRunId: operation.externalRunId,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: operation });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/cancel",
  requirePlatformCapability(PlatformCapabilities.OPERATIONS_MUTATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const operation = await cancelPlatformOperation({
        tenantId: req.tenantId!,
        id: req.params.id,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PlatformOperationCancellation",
        resourceId: operation.id,
        newValues: { status: operation.status },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: operation });
    } catch (error) {
      next(error);
    }
  },
);

const callbackSchema = z.object({
  operationId: z.string().min(1).max(200),
  externalRunId: z.string().min(1).max(500),
  status: z.enum(["RUNNING", "SUCCEEDED", "FAILED"]),
  result: z.unknown().optional(),
  error: z.string().max(4000).optional(),
});

function singleHeader(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export const platformOperationsWebhookRouter = Router();
platformOperationsWebhookRouter.post(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const secret = process.env.PLATFORM_OPERATIONS_WEBHOOK_SECRET?.trim();
      if (!secret) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          503,
          "Platform operations callbacks are not configured.",
        );
      }
      const rawBody = (
        req as Request & { rawBody?: Buffer }
      ).rawBody?.toString("utf8");
      if (
        !rawBody ||
        !verifyPlatformOperationSignature({
          rawBody,
          timestamp: singleHeader(req.headers["x-nexaflow-timestamp"]),
          signature: singleHeader(req.headers["x-nexaflow-signature"]),
          secret,
        })
      ) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          401,
          "Invalid or expired platform operation signature.",
        );
      }
      const operation = await applyPlatformOperationCallback(
        callbackSchema.parse(req.body),
      );
      res.json({ success: true, data: operation });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
