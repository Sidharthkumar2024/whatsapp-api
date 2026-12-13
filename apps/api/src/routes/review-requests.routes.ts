import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { CampaignStatus, CampaignType, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { normalizeRecipientNumbers } from "../services/broadcastRecipients.service";
import { enqueueCampaign, enqueueCampaignResume } from "../services/campaign.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  REVIEW_REQUEST_DESCRIPTION_PREFIX,
  assertReviewTemplateAllowed,
  assertReviewSenderBinding,
  buildReviewTemplateParams,
  getReviewRequestDetail,
  getReviewRequestSummary,
  getReviewTemplateVariableCount,
  isHttpsReviewDestination,
  listAvailableReviewTemplates,
  resolveReviewSendConfig,
  reviewSenderBinding,
} from "../services/reviewRequest.service";
import { assertCampaignQuota } from "../services/quota.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("campaigns"));
const REVIEW_REQUEST_RECIPIENT_LIMIT = 25_000;

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  templateId: z.string().cuid(),
  numbers: z.array(z.string()).min(1).max(REVIEW_REQUEST_RECIPIENT_LIMIT),
  businessName: z.string().trim().min(1).max(120),
  reviewUrl: z.string().url().max(1000).refine(
    isHttpsReviewDestination,
    "Use an HTTPS review destination URL.",
  ),
  bodyParams: z.array(z.string().trim().min(1).max(1000)).max(10).optional(),
  labels: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  scheduledFor: z.string().datetime().optional(),
  consentConfirmed: z.literal(true),
});

router.get("/config", requirePermission(Permissions.CAMPAIGN_CREATE), async (req: RequestWithAuth, res, next) => {
  try {
    const senderResult = await resolveReviewSendConfig(req.tenantId!).then((value) => ({ value })).catch((error: unknown) => {
      if (error instanceof ApiError && error.statusCode < 500) return { error };
      throw error;
    });
    const sender = "value" in senderResult ? senderResult.value : null;
    const templates = sender ? await listAvailableReviewTemplates(req.tenantId!, sender) : [];
    res.set("Cache-Control", "private, no-store");
    res.json({
      success: true,
      data: {
        sender: {
          billing: "META_DIRECT",
          phoneNumberId: sender?.phoneNumberId ?? "",
          displayPhoneNumber: sender?.displayPhoneNumber ?? null,
          configured: Boolean(sender),
          error: sender ? null : ("error" in senderResult ? senderResult.error.message : "Sender unavailable"),
        },
        templates: templates.map(({ metaTemplateId: _metaTemplateId, ...template }) => ({
          ...template,
          variableCount: getReviewTemplateVariableCount(template.bodyText),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", requirePermission(Permissions.CAMPAIGN_CREATE), async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await getReviewRequestSummary(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", requirePermission(Permissions.CAMPAIGN_CREATE), async (req: RequestWithAuth, res, next) => {
  try {
    const pagination = z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(200).default(100),
    }).parse(req.query);
    res.json({
      success: true,
      data: await getReviewRequestDetail(
        req.tenantId!,
        req.params.id,
        pagination.page,
        pagination.pageSize,
      ),
    });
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
      await assertCampaignQuota(req.tenantId!);
      const numbers = normalizeRecipientNumbers(body.numbers, {
        max: REVIEW_REQUEST_RECIPIENT_LIMIT,
      }).map((number) => number.startsWith("+") ? number : `+${number}`);
      if (numbers.length === 0) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "No valid E.164 recipient numbers were found.");
      }
      const sender = await resolveReviewSendConfig(req.tenantId!);
      const template = await assertReviewTemplateAllowed(req.tenantId!, body.templateId, sender);
      const requiredParams = getReviewTemplateVariableCount(template.bodyText);
      if (requiredParams < 2) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Ask-for-Reviews templates must use {{1}} for business name and {{2}} for the review destination URL.",
        );
      }
      const bodyParams = buildReviewTemplateParams(
        requiredParams,
        body.businessName,
        body.reviewUrl,
        body.bodyParams,
      );
      const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
      if (scheduledFor && scheduledFor.getTime() <= Date.now()) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Scheduled time must be in the future.");
      }
      const submittedCount = body.numbers.length;
      const metadata = {
        submittedCount,
        invalidInputCount: Math.max(0, submittedCount - numbers.length),
        reviewUrl: body.reviewUrl,
        businessName: body.businessName,
        consentConfirmed: true,
        reviewSender: reviewSenderBinding(sender),
      };
      const campaign = await prisma.campaign.create({
        data: {
          tenantId: req.tenantId!,
          name: body.name,
          description: `${REVIEW_REQUEST_DESCRIPTION_PREFIX}${JSON.stringify(metadata)}`,
          type: CampaignType.REVIEW_REQUEST,
          status: scheduledFor ? CampaignStatus.SCHEDULED : CampaignStatus.DRAFT,
          templateId: template.id,
          targetContacts: JSON.stringify({
            numbers,
            bodyParams,
            reviewUrl: body.reviewUrl,
            businessName: body.businessName,
            labels: body.labels ?? [],
          }),
          totalContacts: numbers.length,
          scheduledFor,
        },
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "ReviewRequest",
        resourceId: campaign.id,
        newValues: {
          recipients: numbers.length,
          invalidInputCount: metadata.invalidInputCount,
          scheduledFor,
          templateId: template.id,
          consentConfirmed: true,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({
        success: true,
        data: {
          ...campaign,
          acceptedRecipients: numbers.length,
          invalidInputCount: metadata.invalidInputCount,
          dispatched: false,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/send",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const campaign = await prisma.campaign.findFirst({
        where: {
          id: req.params.id,
          tenantId: req.tenantId,
          type: CampaignType.REVIEW_REQUEST,
          status: { in: [CampaignStatus.DRAFT, CampaignStatus.PAUSED] },
        },
      });
      if (!campaign) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Sendable review request not found.");
      const sender = await resolveReviewSendConfig(req.tenantId!);
      assertReviewSenderBinding(campaign.description, sender);
      await assertReviewTemplateAllowed(req.tenantId!, campaign.templateId, sender);
      if (campaign.status === CampaignStatus.PAUSED) {
        await enqueueCampaignResume(campaign.id);
      } else {
        await enqueueCampaign(campaign.id);
      }
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ReviewRequest",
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

export default router;
