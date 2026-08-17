import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import {
  ApiError,
  CampaignStatus,
  CampaignType,
  ErrorCodes,
  Permissions,
} from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { assertCampaignQuota } from "../services/quota.service";
import { enqueueCampaign, enqueueCampaignResume } from "../services/campaign.service";
import { normalizeRecipientNumbers } from "../services/broadcastRecipients.service";
import { requireFeature } from "../services/features.service";
import {
  ComplianceScope,
  enforceCompliance,
} from "../services/compliance.service";
import {
  RETARGET_STATES,
  resolveRetargetAudience,
} from "../services/campaignRetarget.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("campaigns"));

const audienceSchema = z.object({
  contactIds: z.array(z.string().cuid()).optional(),
  tags: z.array(z.string()).optional(),
  // Saved ContactGroups to broadcast to (expanded to members at dispatch).
  groupIds: z.array(z.string().cuid()).optional(),
  // Broadcast: raw recipient numbers uploaded via CSV.
  numbers: z.array(z.string()).max(100_000).optional(),
  allowDuplicates: z.boolean().optional(),
  labels: z.array(z.string()).optional(),
});

const createSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  type: z.nativeEnum(CampaignType).default(CampaignType.BROADCAST),
  templateId: z.string().cuid(),
  audience: audienceSchema,
  scheduledFor: z.string().datetime().optional(),
});

router.get("/", requirePermission(Permissions.CAMPAIGN_CREATE), async (req: RequestWithAuth, res, next) => {
  try {
    const campaigns = await prisma.campaign.findMany({
      where: { tenantId: req.tenantId },
      orderBy: { createdAt: "desc" },
      include: { template: { select: { id: true, name: true } } },
    });
    res.json({ success: true, data: campaigns });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);

      // Gate on the tenant's campaignLimit before the template lookup
      // + compliance pass. The dashboard PlanQuotaBar shows this
      // number; the API has to honor it.
      await assertCampaignQuota(req.tenantId!);

      const template = await prisma.whatsAppTemplate.findFirst({
        where: { id: body.templateId, tenantId: req.tenantId },
      });
      if (!template) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
      }

      // Pre-send Compliance Firewall check. Throws ComplianceBlockedError
      // (→ 403) when the tenant's mode enforces the verdict; otherwise
      // returns the result for audit logging on the response.
      const complianceCheck = await enforceCompliance({
        tenantId: req.tenantId!,
        userId: req.userId,
        scope: ComplianceScope.CAMPAIGN,
        content: template.bodyText,
        heuristicsOnly: true,
      });

      const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
      const status = scheduledFor ? CampaignStatus.SCHEDULED : CampaignStatus.DRAFT;

      // Broadcast: normalize the uploaded numbers (dedupe unless allowed) and
      // store the cleaned audience so the send path has a canonical list.
      const cleanNumbers = body.audience.numbers
        ? normalizeRecipientNumbers(body.audience.numbers, {
            allowDuplicates: body.audience.allowDuplicates,
          })
        : undefined;
      const audience = cleanNumbers ? { ...body.audience, numbers: cleanNumbers } : body.audience;
      const totalContacts = (cleanNumbers?.length ?? 0) + (body.audience.contactIds?.length ?? 0);

      const campaign = await prisma.campaign.create({
        data: {
          tenantId: req.tenantId!,
          name: body.name,
          description: body.description,
          type: body.type,
          status,
          templateId: template.id,
          targetContacts: JSON.stringify(audience),
          totalContacts,
          scheduledFor,
        },
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Campaign",
        resourceId: campaign.id,
        newValues: { name: campaign.name, status: campaign.status },
        ...extractRequestMeta(req),
      });

      res.status(201).json({
        success: true,
        data: campaign,
        meta: {
          compliance: {
            verdict: complianceCheck.verdict,
            score: complianceCheck.score,
            mode: complianceCheck.mode,
            violations: complianceCheck.violations,
            rewrite: complianceCheck.rewrite,
            reasoning: complianceCheck.reasoning,
            checkId: complianceCheck.id,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /campaigns/:id/send — dispatch immediately
router.post(
  "/:id/send",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const campaign = await prisma.campaign.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!campaign) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
      }
      // Enqueue into BullMQ. The worker processes one dispatch at a time and
      // the jobId dedupes against the scan scheduler racing the same campaign.
      if (campaign.status === CampaignStatus.PAUSED) {
        await enqueueCampaignResume(campaign.id);
      } else {
        await enqueueCampaign(campaign.id);
      }
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Campaign",
        resourceId: campaign.id,
        newValues: { dispatchedAt: new Date().toISOString() },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { dispatched: true } });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  requirePermission(Permissions.CAMPAIGN_DELETE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const campaign = await prisma.campaign.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!campaign) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
      }
      if (
        campaign.status === CampaignStatus.RUNNING ||
        campaign.status === CampaignStatus.COMPLETED
      ) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          `Cannot delete a campaign in status ${campaign.status}.`,
        );
      }
      await prisma.campaign.delete({ where: { id: campaign.id } });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "Campaign",
        resourceId: campaign.id,
        ...extractRequestMeta(req),
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// Broadcast retargeting (Phase 2a). Preview the engagement segments of a
// finished campaign, then mint a new draft campaign targeting them.
// ----------------------------------------------------------------------------

const retargetStatesSchema = z
  .array(z.enum(RETARGET_STATES))
  .min(1, "Pick at least one recipient state.");

// GET /api/v1/campaigns/:id/retarget-audience?states=read,replied
router.get(
  "/:id/retarget-audience",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const states = retargetStatesSchema.parse(
        String(req.query.states ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
      const audience = await resolveRetargetAudience({
        tenantId: req.tenantId!,
        campaignId: req.params.id,
        states,
      });
      res.json({
        success: true,
        data: {
          matched: audience.contactIds.length,
          counts: audience.counts,
          sourceRecipients: audience.sourceRecipients,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const retargetSchema = z.object({
  states: retargetStatesSchema,
  name: z.string().min(1).max(120).optional(),
  // Defaults to the source campaign's template; a nudge usually wants a
  // different (approved) template though.
  templateId: z.string().cuid().optional(),
  scheduledFor: z.string().datetime().optional(),
});

// POST /api/v1/campaigns/:id/retarget
router.post(
  "/:id/retarget",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = retargetSchema.parse(req.body);
      await assertCampaignQuota(req.tenantId!);

      const source = await prisma.campaign.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true, name: true, type: true, templateId: true },
      });
      if (!source) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
      }

      const templateId = body.templateId ?? source.templateId;
      const template = await prisma.whatsAppTemplate.findFirst({
        where: { id: templateId, tenantId: req.tenantId },
      });
      if (!template) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
      }

      const audience = await resolveRetargetAudience({
        tenantId: req.tenantId!,
        campaignId: source.id,
        states: body.states,
      });
      if (audience.contactIds.length === 0) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "No recipients match the selected states.",
        );
      }

      // Same Compliance Firewall gate as a fresh campaign create.
      await enforceCompliance({
        tenantId: req.tenantId!,
        userId: req.userId,
        scope: ComplianceScope.CAMPAIGN,
        content: template.bodyText,
        heuristicsOnly: true,
      });

      const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
      const campaign = await prisma.campaign.create({
        data: {
          tenantId: req.tenantId!,
          name: body.name ?? `${source.name} — retarget (${body.states.join(", ")})`,
          description: `Re-broadcast to ${source.name} recipients in state: ${body.states.join(", ")}.`,
          type: source.type,
          status: scheduledFor ? CampaignStatus.SCHEDULED : CampaignStatus.DRAFT,
          templateId: template.id,
          targetContacts: JSON.stringify({
            contactIds: audience.contactIds,
            retargetOf: source.id,
            retargetStates: body.states,
          }),
          totalContacts: audience.contactIds.length,
          scheduledFor,
        },
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Campaign",
        resourceId: campaign.id,
        newValues: {
          name: campaign.name,
          retargetOf: source.id,
          states: body.states,
          totalContacts: campaign.totalContacts,
        },
        ...extractRequestMeta(req),
      });

      res.status(201).json({ success: true, data: campaign });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
