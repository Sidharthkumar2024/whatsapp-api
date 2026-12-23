import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { prisma } from "@nexaflow/db";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import {
  PartnerCapabilities,
  requirePartnerCapability,
  requirePermission,
} from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import {
  createApiKey,
  getApiUsageSummary,
  listApiRequestLogs,
  listApiKeys,
  revokeApiKey,
  updateApiKey,
} from "../services/apiKey.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { getApiMonthUsage } from "../services/apiUsageMonth.service";
import { buildPublicOpenApiSpec } from "../services/openApi.service";
import { assertOwnCredentialMutation } from "../services/impersonation.service";

const router = Router();

router.use(
  requireAuth,
  (req: RequestWithAuth, _res, next) => {
    try { assertOwnCredentialMutation(req); next(); } catch (error) { next(error); }
  },
  requireTenantScope,
  requireFeature("developerPortal"),
  requirePermission(Permissions.API_KEYS_MANAGE),
  requirePartnerCapability(PartnerCapabilities.DEVELOPER_MANAGE),
);

// ADR-088 "Sends from": null = any number (main by default).
const keyNumberSchema = z.string().trim().min(1).max(40).nullable().optional();

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  rateLimit: z.number().int().min(60).max(10_000).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  wabaNumberId: keyNumberSchema,
  readOnly: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  rateLimit: z.number().int().min(60).max(10_000).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  wabaNumberId: keyNumberSchema,
});

// GET /api-keys/numbers — WhatsApp numbers a key can be tied to.
router.get(
  "/numbers",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const numbers = await prisma.wabaNumber.findMany({
        where: { tenantId: req.tenantId!, status: "ACTIVE" },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: { id: true, label: true, displayPhoneNumber: true, isPrimary: true },
      });
      res.json({ success: true, data: numbers });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/usage-summary",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const summary = await getApiUsageSummary(req.tenantId!);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api-keys/usage-month — this month's calls, errors and per-key split.
router.get(
  "/usage-month",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getApiMonthUsage(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/openapi.json",
  (req: RequestWithAuth, res: Response, _next: NextFunction) => {
    const baseUrl =
      process.env.API_URL ??
      `${req.protocol}://${req.get("host") ?? "localhost:3001"}`;
    res
      .status(200)
      .setHeader("Content-Type", "application/json; charset=utf-8")
      .setHeader(
        "Content-Disposition",
        'attachment; filename="nexaflow-openapi.json"',
      )
      .json(buildPublicOpenApiSpec({ serverUrl: baseUrl }));
  },
);

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const keys = await listApiKeys(req.tenantId!);
      res.json({ success: true, data: keys });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const created = await createApiKey({
        tenantId: req.tenantId!,
        userId: req.userId!,
        name: body.name,
        rateLimit: body.rateLimit,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        wabaNumberId: body.wabaNumberId ?? null,
        readOnly: body.readOnly,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "ApiKey",
        resourceId: created.apiKey.id,
        newValues: {
          name: created.apiKey.name,
          rateLimit: created.apiKey.rateLimit,
          expiresAt: created.apiKey.expiresAt,
          wabaNumberId: created.apiKey.wabaNumberId,
          readOnly: created.apiKey.readOnly,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({
        success: true,
        data: {
          ...created.apiKey,
          secret: created.secret,
        },
      });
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
      const updated = await updateApiKey({
        tenantId: req.tenantId!,
        id: req.params.id,
        name: body.name,
        rateLimit: body.rateLimit,
        expiresAt:
          body.expiresAt === undefined
            ? undefined
            : body.expiresAt
              ? new Date(body.expiresAt)
              : null,
        wabaNumberId: body.wabaNumberId,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ApiKey",
        resourceId: updated.id,
        newValues: {
          name: updated.name,
          rateLimit: updated.rateLimit,
          expiresAt: updated.expiresAt,
          wabaNumberId: updated.wabaNumberId,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const revoked = await revokeApiKey({
        tenantId: req.tenantId!,
        id: req.params.id,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "ApiKey",
        resourceId: revoked.id,
        oldValues: {
          name: revoked.name,
          rateLimit: revoked.rateLimit,
          expiresAt: revoked.expiresAt,
          wabaNumberId: revoked.wabaNumberId,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id/logs",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const logs = await listApiRequestLogs({
        tenantId: req.tenantId!,
        apiKeyId: req.params.id,
      });
      res.json({ success: true, data: logs });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
