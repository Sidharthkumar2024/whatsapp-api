// ============================================================================
// Custom attributes (Settings → Custom Attributes) — tenant-scoped CRUD for
// custom field definitions. Gated by TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  createAttribute,
  deleteAttribute,
  listAttributes,
  updateAttribute,
} from "../services/customAttribute.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(
  requireAuth,
  requireTenantScope,
  requirePermission(Permissions.TEAM_MANAGE),
);

const appliesTo = z.enum(["CONVERSATION", "CONTACT"]);
const type = z.enum(["TEXT", "NUMBER", "LINK", "DATE", "LIST", "CHECKBOX"]);
const defaultValue = z
  .union([z.string().max(500), z.number().finite(), z.boolean(), z.null()])
  .optional();

const createSchema = z.object({
  appliesTo,
  label: z.string().trim().min(1).max(60),
  type: type.optional(),
  key: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(200).optional(),
  options: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  defaultValue,
});

const updateSchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  type: type.optional(),
  description: z.string().trim().max(200).nullable().optional(),
  options: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  defaultValue,
});

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = z.object({ appliesTo: appliesTo.optional() }).parse(req.query);
      res.json({
        success: true,
        data: await listAttributes(req.tenantId!, q.appliesTo),
      });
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
      const attribute = await createAttribute(req.tenantId!, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "CustomAttribute",
        resourceId: attribute.id,
        newValues: attribute,
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: attribute });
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
      const attribute = await updateAttribute(
        req.tenantId!,
        req.params.id,
        body,
      );
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "CustomAttribute",
        resourceId: attribute.id,
        newValues: attribute,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: attribute });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteAttribute(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "CustomAttribute",
        resourceId: req.params.id,
        ...extractRequestMeta(req),
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
