import { Router } from "express";
import { z } from "zod";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, LeadStatus, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { emitWebhookEvent } from "../services/webhook.service";
import { dispatchFlowTriggers, dispatchLeadStageChange } from "../services/flow/flowTrigger.service";
import { dealScope, requireCrmAccess } from "../services/crmAccess.service";
import { requireFeature } from "../services/features.service";
import { syncStageFromStatus } from "../services/pipeline.service";
import { recommendLeadFollowUp } from "../services/ai.service";
import { sendLeadFollowUp } from "../services/leadFollowUp.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("crm"), requireCrmAccess);

const createSchema = z.object({
  contactId: z.string().cuid(),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  value: z.number().nonnegative().optional(),
  assigneeId: z.string().cuid().optional(),
});

const updateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.nativeEnum(LeadStatus).optional(),
  value: z.number().nonnegative().nullable().optional(),
  assigneeId: z.string().cuid().nullable().optional(),
  probability: z.number().min(0).max(1).nullable().optional(),
});

const recommendFollowUpSchema = z.object({
  goal: z.string().trim().min(3).max(300).optional(),
});

const followUpStatusSchema = z.enum([
  "RECOMMENDED",
  "SCHEDULED",
  "SENT",
  "DISMISSED",
  "FAILED",
]);

const updateFollowUpSchema = z.object({
  followUpStatus: followUpStatusSchema.optional(),
  followUpDueAt: z.coerce.date().nullable().optional(),
  followUpMessage: z.string().trim().min(1).max(1000).nullable().optional(),
});

function daysBetween(a: Date, b: Date): number {
  return Math.max(0, Math.floor((a.getTime() - b.getTime()) / 86_400_000));
}

async function assertAssignableLeadMember(
  tenantId: string,
  assigneeId: string | null | undefined,
): Promise<void> {
  if (!assigneeId) return;
  const member = await prisma.user.findFirst({
    where: {
      id: assigneeId,
      tenantId,
      role: { in: ["AGENT", "TEAM_LEAD"] },
      status: "ACTIVE",
    },
    select: { id: true },
  });
  if (!member) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Assignee must be an active member of this account.",
    );
  }
}

/** Limits set by a team lead's custom role; agents are checked by assertAgentOwnsLead. */
const leadScope = (req: RequestWithAuth) => (req.userRole === "AGENT" ? {} : dealScope(req));

function assertAgentOwnsLead(
  req: RequestWithAuth,
  lead: { assigneeId: string | null },
): void {
  if (req.userRole === "AGENT" && lead.assigneeId !== req.userId) {
    throw new ApiError(
      ErrorCodes.FORBIDDEN,
      403,
      "This lead is assigned to another agent.",
    );
  }
}

// GET /leads — Kanban view, grouped by status
router.get("/", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res, next) => {
  try {
    const where: Prisma.LeadWhereInput = { tenantId: req.tenantId!, ...leadScope(req) };
    if (req.userRole === "AGENT") {
      where.assigneeId = req.userId!;
    }
    const leads = await prisma.lead.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: { contact: true, assignee: { select: { id: true, name: true } } },
    });
    const grouped: Record<LeadStatus, typeof leads> = {
      [LeadStatus.NEW]: [],
      [LeadStatus.QUALIFIED]: [],
      [LeadStatus.NEGOTIATION]: [],
      [LeadStatus.PROPOSAL_SENT]: [],
      [LeadStatus.NEGOTIATION_FAILED]: [],
      [LeadStatus.CLOSED_WON]: [],
      [LeadStatus.CLOSED_LOST]: [],
    };
    for (const lead of leads) {
      grouped[lead.status as LeadStatus].push(lead);
    }
    res.json({ success: true, data: grouped });
  } catch (err) {
    next(err);
  }
});

// GET /leads/:id — single lead with contact + assignee. AGENT role can
// only read leads assigned to them; everyone else sees any tenant lead.
router.get(
  "/:id",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res, next) => {
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId, ...leadScope(req) },
        include: {
          contact: true,
          assignee: { select: { id: true, name: true } },
        },
      });
      if (!lead) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
      }
      if (req.userRole === "AGENT" && lead.assigneeId !== req.userId) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "This lead is assigned to another agent.",
        );
      }
      res.json({ success: true, data: lead });
    } catch (err) {
      next(err);
    }
  },
);

// POST /leads
router.post("/", requirePermission(Permissions.LEAD_UPDATE), async (req: RequestWithAuth, res, next) => {
  try {
    const body = createSchema.parse(req.body);
    const contact = await prisma.contact.findFirst({
      where: { id: body.contactId, tenantId: req.tenantId },
    });
    if (!contact) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
    }
    if (req.userRole === "AGENT" && body.assigneeId && body.assigneeId !== req.userId) {
      throw new ApiError(
        ErrorCodes.FORBIDDEN,
        403,
        "Agents can only create leads assigned to themselves.",
      );
    }
    const assigneeId = req.userRole === "AGENT" ? req.userId! : body.assigneeId;
    await assertAssignableLeadMember(req.tenantId!, assigneeId);

    const lead = await prisma.lead.create({
      data: {
        tenantId: req.tenantId!,
        contactId: contact.id,
        title: body.title,
        description: body.description,
        value: body.value,
        assigneeId,
        status: LeadStatus.NEW,
      },
      include: { contact: true },
    });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "Lead",
      resourceId: lead.id,
      newValues: { title: lead.title, status: lead.status },
      ...extractRequestMeta(req),
    });
    void emitWebhookEvent(req.tenantId!, "LEAD_CREATED", {
      leadId: lead.id,
      contactId: lead.contactId,
      title: lead.title,
      value: lead.value,
    });
    void dispatchFlowTriggers({
      tenantId: req.tenantId!,
      trigger: "lead_created",
      contactId: lead.contactId,
      initialVars: { leadId: lead.id, leadTitle: lead.title },
    });
    res.status(201).json({ success: true, data: lead });
  } catch (err) {
    next(err);
  }
});

// POST /leads/:id/follow-up/recommend — AI/reasoned next-best-action for a lead
router.post(
  "/:id/follow-up/recommend",
  requireFeature("followUpRecommendations"),
  requirePermission(Permissions.LEAD_UPDATE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const body = recommendFollowUpSchema.parse(req.body);
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId, ...leadScope(req) },
        include: {
          contact: true,
          assignee: { select: { id: true, name: true } },
        },
      });
      if (!lead) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
      }
      assertAgentOwnsLead(req, lead);

      const [tenant, conversation] = await prisma.$transaction([
        prisma.tenant.findUnique({
          where: { id: req.tenantId! },
          select: { name: true },
        }),
        prisma.conversation.findFirst({
          where: { tenantId: req.tenantId, contactId: lead.contactId },
          orderBy: { lastMessageAt: "desc" },
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 20,
              select: { direction: true, content: true, createdAt: true },
            },
          },
        }),
      ]);

      const now = new Date();
      const recommendation = await recommendLeadFollowUp(req.tenantId!, {
        businessName: tenant?.name ?? "the business",
        leadTitle: lead.title,
        leadDescription: lead.description,
        leadStatus: lead.status,
        leadValue: lead.value,
        leadProbability: lead.probability,
        contactName: lead.contact.name,
        contactTags: lead.contact.tags,
        contactOptedOut: lead.contact.optedOut,
        daysSinceLeadUpdated: daysBetween(now, lead.updatedAt),
        daysSinceLastInteraction: lead.contact.lastInteractionAt
          ? daysBetween(now, lead.contact.lastInteractionAt)
          : null,
        recentMessages:
          conversation?.messages
            .slice()
            .reverse()
            .map((m) => ({
              direction: m.direction,
              content: m.content,
              createdAt: m.createdAt.toISOString(),
            })) ?? [],
        goal: body.goal,
      });

      const updated = await prisma.lead.update({
        where: { id: lead.id },
        data: {
          followUpStatus: "RECOMMENDED",
          followUpPriority: recommendation.priority,
          followUpMessage: recommendation.message,
          followUpReason: recommendation.reasoning,
          followUpDueAt: new Date(recommendation.dueAt),
          followUpRecommendedAt: now,
          followUpLastError: null,
        },
        include: {
          contact: true,
          assignee: { select: { id: true, name: true } },
        },
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Lead",
        resourceId: updated.id,
        oldValues: {
          followUpStatus: lead.followUpStatus,
          followUpDueAt: lead.followUpDueAt,
        },
        newValues: {
          followUpStatus: updated.followUpStatus,
          followUpPriority: updated.followUpPriority,
          followUpDueAt: updated.followUpDueAt,
        },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: { lead: updated, recommendation } });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /leads/:id/follow-up — schedule, edit, or dismiss a recommendation
router.patch(
  "/:id/follow-up",
  requireFeature("followUpRecommendations"),
  requirePermission(Permissions.LEAD_UPDATE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const body = updateFollowUpSchema.parse(req.body);
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId, ...leadScope(req) },
      });
      if (!lead) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
      }
      assertAgentOwnsLead(req, lead);
      if (body.followUpStatus === "SCHEDULED") {
        const message = body.followUpMessage ?? lead.followUpMessage;
        const dueAt = body.followUpDueAt ?? lead.followUpDueAt;
        if (!message || !dueAt) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            "A scheduled follow-up needs a message and due date.",
          );
        }
      }

      const updated = await prisma.lead.update({
        where: { id: lead.id },
        data: {
          followUpStatus: body.followUpStatus,
          followUpDueAt: body.followUpDueAt,
          followUpMessage: body.followUpMessage,
          followUpLastError:
            body.followUpStatus === "SCHEDULED" ||
            body.followUpStatus === "RECOMMENDED"
              ? null
              : undefined,
        },
        include: {
          contact: true,
          assignee: { select: { id: true, name: true } },
        },
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "LeadFollowUp",
        resourceId: updated.id,
        oldValues: {
          followUpStatus: lead.followUpStatus,
          followUpDueAt: lead.followUpDueAt,
        },
        newValues: body,
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// POST /leads/:id/follow-up/send — send the current follow-up immediately
router.post(
  "/:id/follow-up/send",
  requireFeature("followUpRecommendations"),
  requirePermission(Permissions.LEAD_UPDATE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId, ...leadScope(req) },
        select: { assigneeId: true },
      });
      if (!lead) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
      }
      assertAgentOwnsLead(req, lead);
      const result = await sendLeadFollowUp(req.params.id, req.tenantId!);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "LeadFollowUpMessage",
        resourceId: req.params.id,
        newValues: { sent: true },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /leads/:id — drag-drop status change or update fields
router.patch("/:id", requirePermission(Permissions.LEAD_UPDATE), async (req: RequestWithAuth, res, next) => {
  try {
    const body = updateSchema.parse(req.body);
    const existing = await prisma.lead.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId, ...leadScope(req) },
    });
    if (!existing) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
    }
    assertAgentOwnsLead(req, existing);
    if (req.userRole === "AGENT" && body.assigneeId !== undefined) {
      throw new ApiError(
        ErrorCodes.FORBIDDEN,
        403,
        "Agents cannot reassign leads.",
      );
    }
    if (body.assigneeId !== undefined) {
      await assertAssignableLeadMember(req.tenantId!, body.assigneeId);
    }

    const closingNow =
      body.status === LeadStatus.CLOSED_WON || body.status === LeadStatus.CLOSED_LOST;

    const updated = await prisma.lead.update({
      where: {
        id: existing.id,
        tenantId: existing.tenantId,
        status: body.status === undefined ? undefined : existing.status,
        assigneeId: req.userRole === "AGENT" ? req.userId : undefined,
      },
      data: {
        ...body,
        closedAt: closingNow ? new Date() : undefined,
        closedWonAt: body.status === LeadStatus.CLOSED_WON ? new Date() : undefined,
      },
      include: { contact: true },
    }).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === "P2025") {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "This lead changed. Refresh it before updating.");
      }
      throw error;
    });

    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "Lead",
      resourceId: updated.id,
      oldValues: { status: existing.status, assigneeId: existing.assigneeId },
      newValues: body,
      ...extractRequestMeta(req),
    });

    if (body.status !== undefined) {
      dispatchLeadStageChange(updated, existing.status);
      await syncStageFromStatus(req.tenantId!, updated.id, updated.status);
    }
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
