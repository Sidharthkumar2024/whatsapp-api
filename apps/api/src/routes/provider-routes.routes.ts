import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import {
  ProviderIncidentStatus,
  ProviderRecoveryAction,
  WhatsAppProviderKey,
} from "@nexaflow/db";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import {
  createProviderRoute,
  deleteProviderRoute,
  listProviderRoutes,
  updateProviderRoute,
} from "../services/providerRoute.service";
import {
  acknowledgeProviderIncident,
  listProviderIncidents,
  recoverProviderIncident,
  scanProviderIncidents,
} from "../services/providerIncident.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

// SuperAdmin-only CRUD for ProviderRoute (T-005e). The route mounts
// after the global auth middleware; SUPER_ADMIN is the only role that
// holds PROVIDER_ROUTE_MANAGE. Every mutation writes an AuditLog row.

const router = Router();
router.use(
  requireAuth,
  requireRole(UserRole.SUPER_ADMIN),
  requirePermission(Permissions.PROVIDER_ROUTE_MANAGE),
);

const createSchema = z.object({
  tenantId: z.string().cuid(),
  providerKey: z.nativeEnum(WhatsAppProviderKey),
  phoneNumberId: z.string().trim().min(1).max(120).nullable().optional(),
  isActive: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
  // Health-based failover target (provider smart-selection "Slice 2").
  fallbackProviderKey: z.nativeEnum(WhatsAppProviderKey).nullable().optional(),
  fallbackConfig: z.record(z.string(), z.unknown()).nullable().optional(),
});

const updateSchema = z.object({
  providerKey: z.nativeEnum(WhatsAppProviderKey).optional(),
  isActive: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
  fallbackProviderKey: z.nativeEnum(WhatsAppProviderKey).nullable().optional(),
  fallbackConfig: z.record(z.string(), z.unknown()).nullable().optional(),
});

const listQuerySchema = z.object({
  tenantId: z.string().cuid().optional(),
});

const incidentListQuerySchema = z.object({
  tenantId: z.string().cuid().optional(),
  status: z.nativeEnum(ProviderIncidentStatus).optional(),
  limit: z.coerce.number().int().min(1).max(250).default(100),
});

const incidentScanSchema = z.object({
  tenantId: z.string().cuid().optional(),
  routeId: z.string().cuid().optional(),
});

const acknowledgmentSchema = z.object({
  note: z.string().trim().min(3).max(500),
});

const recoverySchema = z.object({
  action: z.nativeEnum(ProviderRecoveryAction).refine(
    (action) => action !== ProviderRecoveryAction.AUTO_RECOVERY,
    "AUTO_RECOVERY is system-managed.",
  ),
  note: z.string().trim().min(3).max(1000),
});

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = listQuerySchema.parse(req.query);
      const routes = await listProviderRoutes({ tenantId: q.tenantId });
      res.json({ success: true, data: routes });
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
      if (body.fallbackProviderKey && body.fallbackProviderKey === body.providerKey) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Fallback provider must differ from the primary provider.",
        );
      }
      const created = await createProviderRoute({
        tenantId: body.tenantId,
        providerKey: body.providerKey,
        phoneNumberId: body.phoneNumberId,
        isActive: body.isActive,
        config: body.config ?? null,
        fallbackProviderKey: body.fallbackProviderKey ?? null,
        fallbackConfig: body.fallbackConfig ?? null,
      });
      await logAudit({
        tenantId: created.tenantId,
        userId: req.userId!,
        action: "CREATE",
        resource: "ProviderRoute",
        resourceId: created.id,
        // Never log the raw config — only its redacted preview.
        newValues: {
          providerKey: created.providerKey,
          phoneNumberId: created.phoneNumberId,
          isActive: created.isActive,
          configKeys: created.configPreview
            ? Object.keys(created.configPreview)
            : [],
          fallbackProviderKey: created.fallbackProviderKey,
          fallbackConfigKeys: created.fallbackConfigPreview
            ? Object.keys(created.fallbackConfigPreview)
            : [],
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/incidents",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = incidentListQuerySchema.parse(req.query);
      const incidents = await listProviderIncidents(query);
      res.json({ success: true, data: incidents });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/incidents/scan",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = incidentScanSchema.parse(req.body ?? {});
      const result = await scanProviderIncidents(body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ProviderIncidentScan",
        resourceId: body.routeId ?? body.tenantId ?? "platform",
        newValues: {
          checked: result.checked,
          opened: result.opened,
          resolved: result.resolved,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/incidents/:incidentId/acknowledge",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = acknowledgmentSchema.parse(req.body);
      const incident = await acknowledgeProviderIncident({
        id: req.params.incidentId,
        actorUserId: req.userId!,
        note: body.note,
      });
      await logAudit({
        tenantId: incident.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ProviderIncident",
        resourceId: incident.id,
        newValues: { status: incident.status, acknowledgment: body.note },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: incident });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/incidents/:incidentId/recover",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = recoverySchema.parse(req.body);
      const incident = await recoverProviderIncident({
        id: req.params.incidentId,
        actorUserId: req.userId!,
        action: body.action,
        note: body.note,
      });
      await logAudit({
        tenantId: incident.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ProviderIncidentRecovery",
        resourceId: incident.id,
        newValues: {
          status: incident.status,
          action: body.action,
          note: body.note,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: incident });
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
      const updated = await updateProviderRoute({
        id: req.params.id,
        providerKey: body.providerKey,
        isActive: body.isActive,
        config: body.config,
        fallbackProviderKey: body.fallbackProviderKey,
        fallbackConfig: body.fallbackConfig,
      });
      await logAudit({
        tenantId: updated.tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ProviderRoute",
        resourceId: updated.id,
        newValues: {
          providerKey: updated.providerKey,
          phoneNumberId: updated.phoneNumberId,
          isActive: updated.isActive,
          configKeys: updated.configPreview
            ? Object.keys(updated.configPreview)
            : [],
          fallbackProviderKey: updated.fallbackProviderKey,
          fallbackConfigKeys: updated.fallbackConfigPreview
            ? Object.keys(updated.fallbackConfigPreview)
            : [],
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
      const deleted = await deleteProviderRoute(req.params.id);
      await logAudit({
        tenantId: deleted.tenantId,
        userId: req.userId!,
        action: "DELETE",
        resource: "ProviderRoute",
        resourceId: deleted.id,
        oldValues: {
          providerKey: deleted.providerKey,
          phoneNumberId: deleted.phoneNumberId,
          isActive: deleted.isActive,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
