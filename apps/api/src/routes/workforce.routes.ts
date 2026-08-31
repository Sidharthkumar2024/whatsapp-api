import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  getOwnAgentWorkforce,
  heartbeatAgentPresence,
  listAgentDirectory,
  listAgentWorkforce,
  setOwnAgentAvailability,
  updateAgentWorkforce,
} from "../services/agentWorkforce.service";
import { isValidTimezone } from "../services/businessHours.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const availabilitySchema = z.enum(["AVAILABLE", "BUSY", "OFFLINE"]);
const shiftSchema = z
  .object({
    id: z.string().trim().min(1).max(80).optional(),
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    enabled: z.boolean().default(true),
  })
  .refine((shift) => shift.endMinute > shift.startMinute, {
    message: "Shift end must be after its start.",
    path: ["endMinute"],
  });

const timeOffSchema = z
  .object({
    id: z.string().trim().min(1).max(80).optional(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    reason: z.string().trim().max(200).default(""),
  })
  .refine((leave) => Date.parse(leave.endsAt) > Date.parse(leave.startsAt), {
    message: "Time off must end after it starts.",
    path: ["endsAt"],
  });

const updateWorkforceSchema = z
  .object({
    availability: availabilitySchema.optional(),
    acceptsNewAssignments: z.boolean().optional(),
    maxOpenConversations: z.number().int().min(1).max(100).optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidTimezone, "Timezone must be a valid IANA timezone.")
      .optional(),
    livePresenceEnabled: z.boolean().optional(),
    weeklyShifts: z.array(shiftSchema).max(28).optional(),
    timeOff: z.array(timeOffSchema).max(100).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one workforce field is required.",
  });

const ownAvailabilitySchema = z
  .object({ availability: availabilitySchema })
  .strict();

function assertWorkforceSelfRole(req: RequestWithAuth): void {
  if (req.userRole !== UserRole.AGENT && req.userRole !== UserRole.TEAM_LEAD) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "Only agents and team leads have a workforce presence.",
    );
  }
}

router.get(
  "/directory",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listAgentDirectory(req.tenantId!) });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/",
  requirePermission(Permissions.WORKFORCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({
        success: true,
        data: { members: await listAgentWorkforce(req.tenantId!) },
      });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/members/:memberId",
  requirePermission(Permissions.WORKFORCE_MANAGE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateWorkforceSchema.parse(req.body);
      const member = await updateAgentWorkforce({
        tenantId: req.tenantId!,
        actorRole: req.userRole!,
        memberId: req.params.memberId,
        input: body,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "AgentWorkforce",
        resourceId: member.id,
        newValues: body,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: member });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/me",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      assertWorkforceSelfRole(req);
      res.json({
        success: true,
        data: await getOwnAgentWorkforce(req.tenantId!, req.userId!),
      });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/me/heartbeat",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      assertWorkforceSelfRole(req);
      res.json({
        success: true,
        data: await heartbeatAgentPresence(req.tenantId!, req.userId!),
      });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/me/availability",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      assertWorkforceSelfRole(req);
      const body = ownAvailabilitySchema.parse(req.body);
      const member = await setOwnAgentAvailability({
        tenantId: req.tenantId!,
        userId: req.userId!,
        availability: body.availability,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "AgentAvailability",
        resourceId: req.userId!,
        newValues: { availability: body.availability },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: member });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
