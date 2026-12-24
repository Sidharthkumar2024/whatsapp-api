// ============================================================================
// Teams (Settings → Teams) — tenant-scoped groups + business member lifecycle.
// BUSINESS_ADMIN manages leads/agents; TEAM_LEAD is constrained to agents by
// the member service. Conversations can be assigned to a primary team.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions, UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { requirePermission, requireRole } from "../middleware/rbac";
import {
  createTeam,
  deleteTeam,
  getTeam,
  listAssignableAgents,
  listTeams,
  setTeamAgents,
  updateTeam,
} from "../services/team.service";
import {
  inviteBusinessTeamMember,
  listBusinessTeamMembers,
  resendBusinessTeamInvite,
  sendBusinessMemberPasswordReset,
  updateBusinessTeamMember,
} from "../services/businessTeamMember.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(
  requireAuth,
  requireTenantScope,
  requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD),
);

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

const inviteMemberSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(120),
  role: z.enum(["TEAM_LEAD", "AGENT"]).default("AGENT"),
  assignedTeamId: z.string().trim().min(1).max(64).nullable().optional(),
  customRoleId: z.string().trim().min(1).max(64).nullable().optional(),
});

const updateMemberSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    role: z.enum(["TEAM_LEAD", "AGENT"]).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    assignedTeamId: z.string().trim().min(1).max(64).nullable().optional(),
    customRoleId: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one member field is required.",
  });

// A team lead whose custom role drops "Manage team" can look but not change (ADR-073).
const manageTeam = requirePermission(Permissions.WORKFORCE_MANAGE);
router.use((req: RequestWithAuth, res: Response, next: NextFunction) => (req.method === "GET" ? next() : manageTeam(req, res, next)));

// Business workspace member lifecycle. These routes intentionally live under
// /teams so one settings screen can manage seats and primary team assignment.
router.get(
  "/members",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({
        success: true,
        data: await listBusinessTeamMembers(req.tenantId!),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/members/invite",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = inviteMemberSchema.parse(req.body);
      const member = await inviteBusinessTeamMember({
        tenantId: req.tenantId!,
        actorRole: req.userRole!,
        input: body,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "BusinessTeamMember",
        resourceId: member.id,
        newValues: {
          email: member.email,
          role: member.role,
          assignedTeamId: member.assignedTeamId,
          ...(member.customRole && { customRoleId: member.customRole.id }),
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: member });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/members/:memberId",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateMemberSchema.parse(req.body);
      const member = await updateBusinessTeamMember({
        tenantId: req.tenantId!,
        actorUserId: req.userId!,
        actorRole: req.userRole!,
        memberId: req.params.memberId,
        input: body,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "BusinessTeamMember",
        resourceId: member.id,
        newValues: body,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: member });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/members/:memberId/reset-password",
  requireRole(UserRole.BUSINESS_ADMIN),
  redisRateLimit({ name: "team-password-reset", max: 5, windowMs: 15 * 60_000, key: req => (req as RequestWithAuth).tenantId! }),
  async (req: RequestWithAuth, res, next) => {
    try {
      await sendBusinessMemberPasswordReset(req.tenantId!, req.params.memberId);
      await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "PASSWORD_RESET_REQUEST",
        resource: "User", resourceId: req.params.memberId, ...extractRequestMeta(req) });
      res.json({ success: true, data: { sent: true } });
    } catch (error) { next(error); }
  },
);

router.post(
  "/members/:memberId/resend-invite",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await resendBusinessTeamInvite({
        tenantId: req.tenantId!,
        actorRole: req.userRole!,
        memberId: req.params.memberId,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "BusinessTeamMemberInvite",
        resourceId: req.params.memberId,
        newValues: { resent: true },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { sent: true } });
    } catch (err) {
      next(err);
    }
  },
);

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
    const team = await createTeam(req.tenantId!, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "Team",
      resourceId: team.id,
      newValues: body,
      ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: team });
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
    const team = await updateTeam(req.tenantId!, req.params.id, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "Team",
      resourceId: team.id,
      newValues: body,
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: team });
  } catch (err) {
    next(err);
  }
});

router.put("/:id/agents", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { agentIds } = agentsSchema.parse(req.body);
    const team = await setTeamAgents(req.tenantId!, req.params.id, agentIds);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "TeamMembership",
      resourceId: team.id,
      newValues: { agentIds },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: team });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const team = await getTeam(req.tenantId!, req.params.id);
    await deleteTeam(req.tenantId!, req.params.id);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "DELETE",
      resource: "Team",
      resourceId: team.id,
      oldValues: { name: team.name, memberIds: team.members.map((member) => member.id) },
      ...extractRequestMeta(req),
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
