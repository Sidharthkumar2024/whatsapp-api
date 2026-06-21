// ============================================================================
// Teams (Settings → Teams) — tenant-scoped CRUD + membership. Gated by
// TEAM_MANAGE. Conversations can later be assigned to a team.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  createTeam,
  deleteTeam,
  getTeam,
  listAssignableAgents,
  listTeams,
  setTeamAgents,
  updateTeam,
} from "../services/team.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(280).optional(),
  allowAutoAssign: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(280).nullable().optional(),
  allowAutoAssign: z.boolean().optional(),
});

const agentsSchema = z.object({
  agentIds: z.array(z.string().trim().min(1).max(64)).max(200),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listTeams(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

// Declared before "/:id" so it is not shadowed by the id param route.
router.get("/assignable-agents", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listAssignableAgents(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createTeam(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getTeam(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateTeam(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.put("/:id/agents", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { agentIds } = agentsSchema.parse(req.body);
    res.json({ success: true, data: await setTeamAgents(req.tenantId!, req.params.id, agentIds) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteTeam(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
