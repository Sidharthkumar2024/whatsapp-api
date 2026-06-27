// ============================================================================
// Agent Tasks — internal to-dos for support agents. Reads + status progression
// are open to agents (CONVERSATION_READ); creating/editing/deleting + reassigning
// require TEAM_MANAGE.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  setStatus,
  updateTask,
} from "../services/agentTask.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  dueAt: z.string().datetime().nullable().optional(),
});
const updateSchema = createSchema.partial();
const statusSchema = z.object({ status: z.enum(TASK_STATUSES) });

router.get(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { status, assigneeId } = req.query as { status?: string; assigneeId?: string };
      res.json({ success: true, data: await listTasks(req.tenantId!, { status, assigneeId }) });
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
      res.json({ success: true, data: await getTask(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission(Permissions.TEAM_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const task = await createTask(req.tenantId!, { ...body, createdById: req.userId });
      res.status(201).json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  requirePermission(Permissions.TEAM_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      res.json({ success: true, data: await updateTask(req.tenantId!, req.params.id, body) });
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
      res.json({ success: true, data: await setStatus(req.tenantId!, req.params.id, status) });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  requirePermission(Permissions.TEAM_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteTask(req.tenantId!, req.params.id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
