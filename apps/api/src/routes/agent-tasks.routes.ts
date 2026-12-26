// ============================================================================
// Agent Tasks — internal to-dos for support agents. Reads + status progression
// are open to agents (CONVERSATION_READ). Agents can also raise a task from a
// chat or deal they can open (a bug, a billing question): the work type decides
// who gets it. Editing, naming a person and deleting need WORKFORCE_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  addTaskComment,
  createTask,
  deleteTask,
  getTask,
  listTaskComments,
  listTasks,
  setStatus,
  taskViewer,
  updateTask,
} from "../services/agentTask.service";
import { conversationAssignmentScope } from "../services/conversationAccess";
import { dealScope } from "../services/crmAccess.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  dueAt: z.string().datetime().nullable().optional(),
  workTypeId: z.string().min(1).max(40).nullable().optional(),
});
const raiseSchema = createSchema.extend({
  conversationId: z.string().min(1).max(40).optional(),
  leadId: z.string().min(1).max(40).optional(),
});
const updateSchema = createSchema.partial();

const mayManage = (req: RequestWithAuth) =>
  (req.userRole === UserRole.BUSINESS_ADMIN || req.userRole === UserRole.TEAM_LEAD) &&
  RolePermissions[req.userRole].includes(Permissions.WORKFORCE_MANAGE) &&
  (!req.customRole || req.customRole.permissions.includes(Permissions.WORKFORCE_MANAGE));

/** The chat or deal a task comes from must be one the caller can open. */
async function taskSource(req: RequestWithAuth, conversationId?: string, leadId?: string) {
  const tenantId = req.tenantId!;
  const [conversation, deal] = await Promise.all([
    conversationId ? prisma.conversation.findFirst({
      where: { id: conversationId, tenantId, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) }, select: { contactId: true },
    }) : null,
    leadId ? prisma.lead.findFirst({ where: { id: leadId, tenantId, ...dealScope(req) }, select: { contactId: true } }) : null,
  ]);
  if (conversationId && !conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  if (leadId && !deal) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
  return { conversationId, leadId, contactId: conversation?.contactId ?? deal?.contactId };
}
const statusSchema = z.object({ status: z.enum(TASK_STATUSES) });

router.get(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { status, assigneeId, leadId, conversationId } = z.object({
        status: z.enum(TASK_STATUSES).optional(), assigneeId: z.string().max(40).optional(),
        leadId: z.string().max(40).optional(), conversationId: z.string().max(40).optional(),
      }).parse(req.query);
      res.json({
        success: true,
        data: await listTasks(req.tenantId!, {
          status, assigneeId, leadId, conversationId,
        }, taskViewer(req)),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({
        success: true,
        data: {
          ...(await getTask(req.tenantId!, req.params.id, taskViewer(req))),
          comments: await listTaskComments(req.tenantId!, req.params.id),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { conversationId, leadId, ...body } = raiseSchema.parse(req.body);
      if (!mayManage(req)) {
        if (!body.workTypeId || (!conversationId && !leadId)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Open a chat or deal and choose the kind of work to raise a task.");
        if (body.assigneeId !== undefined) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The task goes to the right person automatically.");
      }
      const source = await taskSource(req, conversationId, leadId);
      const task = await createTask(req.tenantId!, { ...body, ...source, createdById: req.userId });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "AgentTask",
        resourceId: task.id,
        newValues: { title: task.title, assigneeId: task.assigneeId, priority: task.priority },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD),
  requirePermission(Permissions.WORKFORCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const task = await updateTask(req.tenantId!, req.params.id, body, taskViewer(req));
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "AgentTask",
        resourceId: task.id,
        newValues: body,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  },
);

// Agents may progress their own tasks without full edit rights.
router.patch(
  "/:id/status",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { status } = statusSchema.parse(req.body);
      const task = await setStatus(
        req.tenantId!,
        req.params.id,
        status,
        taskViewer(req),
        req.userId,
      );
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "AgentTask",
        resourceId: task.id,
        newValues: { status: task.status },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/comments",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { body } = z.object({ body: z.string().trim().min(1).max(2000) }).strict().parse(req.body);
      const comment = await addTaskComment(req.tenantId!, req.params.id, req.userId!, body, taskViewer(req));
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "AgentTaskComment", resourceId: comment.id,
        newValues: { taskId: req.params.id }, ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: { id: comment.id } });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD),
  requirePermission(Permissions.WORKFORCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const task = await getTask(req.tenantId!, req.params.id, taskViewer(req));
      await deleteTask(req.tenantId!, req.params.id, taskViewer(req));
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "AgentTask",
        resourceId: task.id,
        oldValues: { title: task.title, assigneeId: task.assigneeId },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { id: task.id } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
