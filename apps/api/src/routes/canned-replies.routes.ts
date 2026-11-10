import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const shortcutSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^\/[a-z0-9_-]+$/, "Shortcut must start with / and use lowercase letters, digits, _ or -");

const additionalMessagesSchema = z.array(
  z.string().max(1024).refine((message) => message.trim().length > 0, "Message must contain text."),
).max(4).optional();

const createSchema = z.object({
  shortcut: shortcutSchema,
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(1024),
  additionalMessages: additionalMessagesSchema,
});

const updateSchema = z.object({
  shortcut: shortcutSchema.optional(),
  title: z.string().min(1).max(80).optional(),
  body: z.string().min(1).max(1024).optional(),
  additionalMessages: additionalMessagesSchema,
});

function writeError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return new ApiError(ErrorCodes.CONFLICT, 409, "A canned reply with this shortcut already exists.");
    }
    if (error.code === "P2025") {
      return new ApiError(ErrorCodes.NOT_FOUND, 404, "Canned reply not found.");
    }
  }
  return error;
}

function auditChange(req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", id: string) {
  return logAudit({
    tenantId: req.tenantId!,
    userId: req.userId!,
    action,
    resource: "CannedReply",
    resourceId: id,
    ...extractRequestMeta(req),
  });
}

router.get(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    try {
      const items = await prisma.cannedReply.findMany({
        where: { tenantId: req.tenantId },
        orderBy: { shortcut: "asc" },
      });
      _res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const created = await prisma.cannedReply.create({
        data: { tenantId: req.tenantId!, ...body },
      });
      await auditChange(req, "CREATE", created.id);
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(writeError(err));
    }
  },
);

router.patch(
  "/:id",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const updated = await prisma.cannedReply.update({
        where: { id: req.params.id, tenantId: req.tenantId! },
        data: body,
      });
      if (Object.keys(body).length > 0) await auditChange(req, "UPDATE", updated.id);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(writeError(err));
    }
  },
);

router.delete(
  "/:id",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const deleted = await prisma.cannedReply.delete({
        where: { id: req.params.id, tenantId: req.tenantId! },
      });
      await auditChange(req, "DELETE", deleted.id);
      res.json({ success: true });
    } catch (err) {
      next(writeError(err));
    }
  },
);

export default router;
