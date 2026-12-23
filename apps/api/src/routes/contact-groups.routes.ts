// ============================================================================
// Contact groups (Contacts → Groups) — tenant-scoped CRUD + membership.
// Reads: CONTACT_READ; writes: CONTACT_CREATE; deletes: CONTACT_DELETE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  addMembers,
  createGroup,
  deleteGroup,
  listGroups,
  listMembers,
  removeMember,
  updateGroup,
} from "../services/contactGroup.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  color: z.string().trim().max(20).optional(),
});
const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  color: z.string().trim().max(20).optional(),
});
const membersSchema = z.object({
  contactIds: z.array(z.string().min(1)).min(1).max(2000),
});

router.get(
  "/",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listGroups(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/", auditAfter("CREATE", "ContactGroup"),
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      res.status(201).json({ success: true, data: await createGroup(req.tenantId!, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id", auditAfter("UPDATE", "ContactGroup"),
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      res.json({ success: true, data: await updateGroup(req.tenantId!, req.params.id, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id", auditAfter("DELETE", "ContactGroup"),
  requirePermission(Permissions.CONTACT_DELETE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteGroup(req.tenantId!, req.params.id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id/members",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listMembers(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/members", auditAfter("UPDATE", "ContactGroup"),
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = membersSchema.parse(req.body);
      res.json({ success: true, data: await addMembers(req.tenantId!, req.params.id, body.contactIds) });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id/members/:contactId", auditAfter("UPDATE", "ContactGroup"),
  requirePermission(Permissions.CONTACT_DELETE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await removeMember(req.tenantId!, req.params.id, req.params.contactId);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
