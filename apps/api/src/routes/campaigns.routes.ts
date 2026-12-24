import { cleanOfferValues, isOfferTemplate, type OfferValues } from "../services/limitedTimeOffer";
import { Router, Response, NextFunction } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import {
  ApiError,
  CampaignStatus,
  CampaignType,
  ErrorCodes,
  MessageStatus,
  Permissions,
} from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requireExportAllowed, requirePermission } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { assertCampaignQuota } from "../services/quota.service";
import {
  campaignRecurrenceSchema,
  createRecurringCampaign,
  exposeCampaignRecurrences,
  readCampaignRecurrence,
  recurringCampaignDates,
} from "../services/campaignRecurrence.service";
import {
  campaignTemplateIssue,
  enqueueCampaign,
  CAMPAIGN_RETRY_HOURS,
  campaignHeaderLocationSchema,
  campaignLocationHeader,
  campaignMediaHeader,
  campaignUsesNativeGif,
  enqueueCampaignResume,
  parseAudience,
  renderCampaignTemplateBody,
  resolveAudience,
  stopCampaignSchedule,
  type CampaignAudience,
} from "../services/campaign.service";
import { normalizeRecipientNumbers } from "../services/broadcastRecipients.service";
import { canUseNativeGifTemplates } from "../services/whatsapp/metaMarketingMessages";
import { countAudience, tierDailyLimit } from "../services/campaignPersonalize";
import { requireFeature } from "../services/features.service";
import { campaignReportCsv, findCampaignReport,
  listCampaignSkips, getCampaignDeliverySummary, listCampaignReportAttempts, requireCampaignReportId } from "../services/campaignReport.service";
import {
  ComplianceScope,
  enforceCompliance,
} from "../services/compliance.service";
import {
  RETARGET_STATES,
  resolveRetargetAudience,
} from "../services/campaignRetarget.service";
import {
  createCampaignExperiment,
  EXPERIMENT_METRICS,
  getCampaignExperiment,
  listCampaignExperimentVariants,
  selectCampaignExperimentWinner,
} from "../services/campaignExperiment.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("campaigns"));

const bodyParamsSchema = z.array(z.string().trim().min(1).max(1024)).max(20).optional();
const scheduledForSchema = z.string().datetime()
  .refine((value) => Date.parse(value) > Date.now(), "Scheduled time must be in the future.")
  .optional();
const retargetStatesSchema = z.array(z.enum(RETARGET_STATES)).min(1, "Pick at least one recipient state.").max(RETARGET_STATES.length);
const audienceFields = z.object({
  allContacts: z.literal(true).optional(),
  retarget: z.object({ campaignId: z.string().cuid(), states: retargetStatesSchema }).strict().optional(),
  contactIds: z.array(z.string().cuid()).optional(),
  tags: z.array(z.string()).optional(),
  // Saved ContactGroups to broadcast to (expanded to members at dispatch).
  groupIds: z.array(z.string().cuid()).optional(),
  // Broadcast: raw recipient numbers uploaded via CSV.
  numbers: z.array(z.string()).max(100_000).optional(),
  allowDuplicates: z.boolean().optional(),
  labels: z.array(z.string()).optional(),
  bodyParams: bodyParamsSchema,
  // Filtered audience: re-checked at every send, so repeats stay live.
  filterSpec: z.object({
    tagsAny: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
    tagsAll: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
    inactiveSinceDays: z.number().int().min(1).max(3650).optional(),
    interactedWithinDays: z.number().int().min(1).max(3650).optional(),
    hasEmail: z.boolean().optional(),
  }).strict().optional(),
  // Per-recipient values from an uploaded CSV, keyed by phone digits.
  recipientParams: z.record(z.string().regex(/^[0-9]{6,16}$/), z.array(z.string().max(1024)).max(20))
    .refine((r) => Object.keys(r).length <= 20_000, "Upload at most 20,000 rows with personal values.")
    .optional(),
});

function exclusiveAudience({ allContacts, retarget, contactIds, groupIds, tags, numbers, filterSpec, labels }: z.infer<typeof audienceFields>) {
  if (!allContacts && !retarget) return true;
  return !(allContacts && retarget) && !(contactIds || groupIds || tags || numbers || filterSpec || labels);
}

const audienceSchema = audienceFields.refine(exclusiveAudience, "Choose only one audience source.");
const previewAudienceSchema = audienceFields.omit({ numbers: true, recipientParams: true }).refine(exclusiveAudience, "Choose only one audience source.");

async function prepareCampaignAudience(tenantId: string, input: z.infer<typeof audienceFields>): Promise<CampaignAudience> {
  const { retarget, ...audience } = input;
  if (!retarget) return audience;
  const { contactIds } = await resolveRetargetAudience({ tenantId, campaignId: retarget.campaignId, states: retarget.states });
  return { ...audience, contactIds, requireRecordedOptIn: true };
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  type: z.nativeEnum(CampaignType).default(CampaignType.BROADCAST),
  templateId: z.string().cuid(),
  audience: audienceSchema,
  scheduledFor: scheduledForSchema,
  recurrence: campaignRecurrenceSchema.optional(),
  retryAfterHours: z.number().int().refine((hours) => CAMPAIGN_RETRY_HOURS.includes(hours), "Choose an available retry delay.").optional(),
  headerMediaUrl: z.string().trim().max(2048).optional(),
  headerLocation: campaignHeaderLocationSchema.optional(),
  // Limited-time offer templates only (ADR-075).
  offer: z.object({ expiresAt: z.string().datetime().optional(), couponCode: z.string().trim().max(15).optional() }).optional(),
  // ADR-086: false keeps these messages out of inbox threads.
  showInInbox: z.boolean().default(true),
}).refine(
  ({ recurrence, scheduledFor, type }) => !recurrence || Boolean(scheduledFor && type === CampaignType.BROADCAST),
  { message: "A repeating broadcast needs a future first send time.", path: ["recurrence"] },
).refine(
  ({ retryAfterHours, recurrence, type }) => retryAfterHours === undefined || (!recurrence && type === CampaignType.BROADCAST),
  { message: "Retry delays are available for one-time broadcasts.", path: ["retryAfterHours"] },
);
const requireCampaignSend = requirePermission(Permissions.CAMPAIGN_SEND);
const requireCampaignSchedule = (req: RequestWithAuth, res: Response, next: NextFunction) =>
  req.body?.scheduledFor === undefined ? next() : requireCampaignSend(req, res, next);
const recurrenceEnabled = () => process.env.CAMPAIGN_RECURRENCE_ENABLED === "true";

async function requireCampaignGif(tenantId: string, template: { category?: string; headerType?: string | null; headerMediaUrl?: string | null }, override?: string) {
  if (!campaignUsesNativeGif(template)) return;
  if (template.category !== "MARKETING") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF headers are supported on marketing templates.");
  if (!await canUseNativeGifTemplates(tenantId)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A GIF header needs an eligible WhatsApp number connected to Meta Marketing Messages.");
  }
  campaignMediaHeader(template, override);
}

const experimentCreateSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  templateAId: z.string().cuid(),
  templateBId: z.string().cuid(),
  bodyParamsA: bodyParamsSchema,
  bodyParamsB: bodyParamsSchema,
  headerLocationA: campaignHeaderLocationSchema.optional(),
  headerLocationB: campaignHeaderLocationSchema.optional(),
  allocationA: z.number().int().min(10).max(90).default(50),
  audience: audienceSchema,
  scheduledFor: scheduledForSchema,
  showInInbox: z.boolean().default(true),
});

router.get(
  "/",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res, next) => {
    try {
      const campaigns = await prisma.campaign.findMany({
        where: { tenantId: req.tenantId },
        orderBy: [{ createdAt: "desc" }, { scheduledFor: "asc" }, { id: "asc" }],
        include: { template: { select: { id: true, name: true } } },
      });
      res.json({ success: true, data: exposeCampaignRecurrences(campaigns) });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/capabilities",
  requirePermission(Permissions.CAMPAIGN_CREATE, Permissions.CAMPAIGN_SEND),
  async (_req, res) => {
    res.set("Cache-Control", "no-store");
    // The limit is advisory (a wizard warning); never fail capabilities over it.
    const tenant = await Promise.resolve()
      .then(() => prisma.tenant.findUnique({ where: { id: (_req as RequestWithAuth).tenantId! }, select: { wabaMessagingLimitTier: true } }))
      .catch(() => null);
    const nativeGifEnabled = process.env.META_NATIVE_GIF_ENABLED === "true"
      && await canUseNativeGifTemplates((_req as RequestWithAuth).tenantId!).catch(() => false);
    res.json({
      success: true,
      data: {
        recurrenceEnabled: recurrenceEnabled(),
        messagingLimitTier: tenant?.wabaMessagingLimitTier ?? null,
        dailyLimit: tierDailyLimit(tenant?.wabaMessagingLimitTier),
        ...(nativeGifEnabled && { nativeGifEnabled }),
      },
    });
  },
);

// POST /campaigns/audience-preview — how many people a selection reaches now
// (opted-out and non-WhatsApp contacts are already left out).
router.post(
  "/audience-preview",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { audience } = z.object({ audience: previewAudienceSchema }).parse(req.body);
      const reached = await countAudience(req.tenantId!, await prepareCampaignAudience(req.tenantId!, audience));
      res.json({ success: true, data: reached });
    } catch (err) {
      next(err);
    }
  },
);

const reportFilters = z.object({
  status: z.nativeEnum(MessageStatus).optional(),
  search: z.string().trim().max(120).optional(),
  attempt: z.string().regex(/^[1-9][0-9]{0,9}$/).transform(Number).pipe(z.number().int().max(2_147_483_647)).optional(),
});
const reportPage = reportFilters.extend({ after: z.string().cuid().optional() });
const requireCampaignReport = requirePermission(Permissions.CAMPAIGN_CREATE, Permissions.CONTACT_READ);

// Weekly marketing limit per customer (ADR-129). Null = no limit.
router.get("/marketing-limit", requirePermission(Permissions.CAMPAIGN_CREATE), async (req: RequestWithAuth, res, next) => {
  try {
    const tenant = await prisma.tenant.findUnique({ where: { id: req.tenantId! }, select: { marketingWeeklyLimit: true } });
    res.json({ success: true, data: { weeklyLimit: tenant?.marketingWeeklyLimit ?? null } });
  } catch (err) { next(err); }
});

router.put("/marketing-limit", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res, next) => {
  try {
    const { weeklyLimit } = z.object({ weeklyLimit: z.number().int().min(1).max(20).nullable() }).strict().parse(req.body);
    await prisma.tenant.update({ where: { id: req.tenantId! }, data: { marketingWeeklyLimit: weeklyLimit } });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "MarketingLimit", resourceId: req.tenantId!,
      newValues: { weeklyLimit }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { weeklyLimit } });
  } catch (err) { next(err); }
});

router.get("/delivery-summary", requireCampaignReport, async (req: RequestWithAuth, res, next) => {
  try {
    const { after } = z.object({ after: z.string().cuid().optional() }).parse(req.query);
    const data = await getCampaignDeliverySummary(req.tenantId!, after);
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/report", requireCampaignReport, async (req: RequestWithAuth, res, next) => {
  try {
    const filters = reportPage.parse(req.query);
    const campaign = await findCampaignReport(req.tenantId!, req.params.id);
    const attempts = await listCampaignReportAttempts(req.tenantId!, campaign.id, filters);
    res.set("Cache-Control", "private, no-store");
    res.json({ success: true, data: { campaign, ...attempts } });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/report/skipped", requireCampaignReport, async (req: RequestWithAuth, res, next) => {
  try {
    const campaignId = await requireCampaignReportId(req.tenantId!, req.params.id);
    const after = typeof req.query.after === "string" && req.query.after.length <= 40 ? req.query.after : undefined;
    res.set("Cache-Control", "private, no-store");
    res.json({ success: true, data: await listCampaignSkips(req.tenantId!, campaignId, after) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/report.csv", requireCampaignReport, requireExportAllowed, async (req: RequestWithAuth, res, next) => {
  try {
    const filters = reportFilters.parse(req.query);
    const campaignId = await requireCampaignReportId(req.tenantId!, req.params.id);
    res.type("text/csv").attachment("campaign-delivery.csv").set("Cache-Control", "private, no-store");
    await pipeline(Readable.from(campaignReportCsv(req.tenantId!, campaignId, filters)), res);
  } catch (err) {
    if (!res.destroyed) next(err);
  }
});

router.post(
  "/",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  requireCampaignSchedule,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      if (body.recurrence && !recurrenceEnabled()) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Repeating broadcasts are unavailable.");
      }

      // Gate on the tenant's campaignLimit before the template lookup
      // + compliance pass. The dashboard PlanQuotaBar shows this
      // number; the API has to honor it.
      if (!body.recurrence) await assertCampaignQuota(req.tenantId!);

      const template = await prisma.whatsAppTemplate.findFirst({
        where: { id: body.templateId, tenantId: req.tenantId },
      });
      if (!template) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
      }
      // Limited-time offers: one-time broadcasts only, and the offer must
      // still be running at the first send.
      const isOffer = isOfferTemplate(template);
      if (isOffer && body.recurrence) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Limited-time offers can't repeat.");
      const firstSendAt = body.scheduledFor ? Date.parse(body.scheduledFor) : Date.now();
      const issue = campaignTemplateIssue(template, body.audience.bodyParams, isOffer ? body.offer ?? null : undefined, firstSendAt);
      if (issue) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issue);
      const templateOffer = isOffer ? cleanOfferValues(template, body.offer ?? null, firstSendAt) : null;
      if (body.type === CampaignType.REVIEW_REQUEST && ["GIF", "LOCATION"].includes(template.headerType?.toUpperCase() ?? "")) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Use a broadcast for a location or GIF header.");
      }
      campaignLocationHeader(template, body.headerLocation);
      if (campaignUsesNativeGif(template)) await requireCampaignGif(req.tenantId!, template, body.headerMediaUrl);
      else if (body.type === CampaignType.BROADCAST || body.headerMediaUrl) campaignMediaHeader(template, body.headerMediaUrl);

      // Pre-send Compliance Firewall check. Throws ComplianceBlockedError
      // (→ 403) when the tenant's mode enforces the verdict; otherwise
      // returns the result for audit logging on the response.
      const complianceCheck = await enforceCompliance({
        tenantId: req.tenantId!,
        userId: req.userId,
        scope: ComplianceScope.CAMPAIGN,
        content: renderCampaignTemplateBody(template.bodyText, body.audience.bodyParams),
        heuristicsOnly: true,
      });

      const scheduledFor = body.scheduledFor
        ? new Date(body.scheduledFor)
        : null;
      const status = scheduledFor
        ? CampaignStatus.SCHEDULED
        : CampaignStatus.DRAFT;

      // Broadcast: normalize the uploaded numbers (dedupe unless allowed) and
      // store the cleaned audience so the send path has a canonical list.
      const cleanNumbers = body.audience.numbers
        ? normalizeRecipientNumbers(body.audience.numbers, {
            allowDuplicates: body.audience.allowDuplicates,
          })
        : undefined;
      const tenantId = req.tenantId!;
      const preparedAudience = await prepareCampaignAudience(tenantId, body.audience);
      // Materialize retargeting once. All contacts remains dynamic, with an empty
      // legacy selector so an older worker cannot interpret it as tenant-wide.
      const retargetContactIds = body.audience.retarget
        ? (await resolveAudience(tenantId, preparedAudience)).map(({ id }) => id)
        : undefined;
      const eligibleCount = preparedAudience.allContacts
        ? (await countAudience(tenantId, preparedAudience)).count
        : retargetContactIds?.length;
      if (eligibleCount === 0) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "No opted-in WhatsApp contacts match this audience.");
      }
      const audience = {
        ...preparedAudience,
        ...(preparedAudience.allContacts ? { contactIds: [] } : retargetContactIds && { contactIds: retargetContactIds }),
        ...(cleanNumbers && { numbers: cleanNumbers }),
        ...(body.retryAfterHours !== undefined && { retryAfterHours: body.retryAfterHours }),
        ...(body.headerMediaUrl !== undefined && { headerMediaUrl: body.headerMediaUrl }),
        ...(body.headerLocation && { headerLocation: body.headerLocation }),
      };
      const totalContacts = eligibleCount ??
        (cleanNumbers?.length ?? 0) + (body.audience.contactIds?.length ?? 0);

      const filter = audience.filterSpec;
      const hasAudienceFilter = filter && (filter.tagsAny?.length || filter.tagsAll?.length || filter.inactiveSinceDays || filter.interactedWithinDays || filter.hasEmail !== undefined);
      if (body.recurrence && !(audience.allContacts || audience.contactIds?.length || audience.groupIds?.length || audience.tags?.length || audience.numbers?.length || hasAudienceFilter)) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose recipients for this repeating broadcast.");
      }
      const campaignInput = {
        tenantId: req.tenantId!,
        name: body.name,
        description: body.description,
        type: body.type,
        templateId: template.id,
        targetContacts: JSON.stringify(audience),
        templateOffer: templateOffer ? (templateOffer as object) : undefined,
        showInInbox: body.showInInbox,
      };
      const actor = { userId: req.userId!, ...extractRequestMeta(req) };
      const recurrenceDates = body.recurrence && scheduledFor ? recurringCampaignDates(scheduledFor, body.recurrence) : [];
      if (body.recurrence && !body.recurrence.forever && recurrenceDates.length < 2) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The end date leaves fewer than two sends. Pick a later end date.");
      }
      const campaign = body.recurrence && scheduledFor
        ? await createRecurringCampaign(
            campaignInput, recurrenceDates,
            body.recurrence.forever ? { ...body.recurrence, totalRuns: undefined } : { ...body.recurrence, totalRuns: recurrenceDates.length },
            actor,
          )
        : await prisma.campaign.create({ data: { ...campaignInput, status, totalContacts, scheduledFor } });
      if (!body.recurrence) {
        await logAudit({
          tenantId: req.tenantId!,
          ...actor,
          action: "CREATE",
          resource: "Campaign",
          resourceId: campaign.id,
          newValues: { name: campaign.name, status: campaign.status, retryAfterHours: body.retryAfterHours },
        });
      }

      res.status(201).json({
        success: true,
        data: body.recurrence ? exposeCampaignRecurrences([campaign])[0] : campaign,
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

// POST /campaigns/experiments — create two deterministic, non-overlapping
// campaign variants that reuse the normal dispatch/compliance/wallet pipeline.
router.post(
  "/experiments",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  requireCampaignSchedule,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = experimentCreateSchema.parse(req.body);
      if (body.templateAId === body.templateBId) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "A/B variants must use different templates.",
        );
      }
      await assertCampaignQuota(req.tenantId!, 2);

      const templates = await prisma.whatsAppTemplate.findMany({
        where: {
          tenantId: req.tenantId!,
          id: { in: [body.templateAId, body.templateBId] },
        },
      });
      if (templates.length !== 2) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "One or more templates were not found.",
        );
      }
      for (const template of templates) {
        const issue = campaignTemplateIssue(template, template.id === body.templateAId ? body.bodyParamsA : body.bodyParamsB);
        if (issue) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issue);
        campaignLocationHeader(template, template.id === body.templateAId ? body.headerLocationA : body.headerLocationB);
        await requireCampaignGif(req.tenantId!, template);
      }
      await Promise.all(
        templates.map((template) =>
          enforceCompliance({
            tenantId: req.tenantId!,
            userId: req.userId,
            scope: ComplianceScope.CAMPAIGN,
            content: renderCampaignTemplateBody(template.bodyText, template.id === body.templateAId ? body.bodyParamsA : body.bodyParamsB),
            heuristicsOnly: true,
          }),
        ),
      );

      const cleanNumbers = body.audience.numbers
        ? normalizeRecipientNumbers(body.audience.numbers, {
            allowDuplicates: body.audience.allowDuplicates,
          })
        : undefined;
      const preparedAudience = await prepareCampaignAudience(req.tenantId!, body.audience);
      const audience = cleanNumbers
        ? { ...preparedAudience, numbers: cleanNumbers }
        : preparedAudience;
      const contacts = await resolveAudience(req.tenantId!, audience);
      const experiment = await createCampaignExperiment({
        tenantId: req.tenantId!,
        name: body.name,
        description: body.description,
        templateAId: body.templateAId,
        templateBId: body.templateBId,
        bodyParamsA: body.bodyParamsA,
        bodyParamsB: body.bodyParamsB,
        ...(body.headerLocationA && { headerLocationA: body.headerLocationA }),
        ...(body.headerLocationB && { headerLocationB: body.headerLocationB }),
        contactIds: contacts.map((contact) => contact.id),
        allocationA: body.allocationA,
        scheduledFor: body.scheduledFor ? new Date(body.scheduledFor) : null,
        showInInbox: body.showInInbox,
        ...(audience.allContacts || audience.requireRecordedOptIn ? { requireRecordedOptIn: true } : {}),
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "CampaignExperiment",
        resourceId: experiment.groupId,
        newValues: {
          name: body.name,
          allocationA: body.allocationA,
          variants: experiment.variants.map((variant) => ({
            id: variant.id,
            variant: variant.variantId,
            totalContacts: variant.totalContacts,
          })),
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: experiment });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id/experiment",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = z
        .object({ metric: z.enum(EXPERIMENT_METRICS).optional() })
        .parse(req.query);
      res.json({
        success: true,
        data: await getCampaignExperiment(
          req.tenantId!,
          req.params.id,
          query.metric,
        ),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/experiment/send",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const variants = await listCampaignExperimentVariants(
        req.tenantId!,
        req.params.id,
      );
      const dispatchable = variants.filter((variant) => variant.status === CampaignStatus.PAUSED || variant.status === CampaignStatus.DRAFT || variant.status === CampaignStatus.SCHEDULED);
      const templates = await prisma.whatsAppTemplate.findMany({
        where: { tenantId: req.tenantId, id: { in: dispatchable.map((variant) => variant.templateId) } },
        select: { id: true, status: true, bodyText: true, templateType: true, category: true, headerType: true, headerMediaUrl: true },
      });
      for (const variant of dispatchable) {
        const template = templates.find((entry) => entry.id === variant.templateId);
        const audience = parseAudience(variant.targetContacts);
        const issue = template ? campaignTemplateIssue(template, audience.bodyParams) : "Campaign template was not found.";
        if (issue) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issue);
        if (template) {
          campaignLocationHeader(template, audience.headerLocation);
          await requireCampaignGif(req.tenantId!, template, audience.headerMediaUrl);
        }
      }
      for (const variant of dispatchable) {
        if (variant.status === CampaignStatus.PAUSED) {
          await enqueueCampaignResume(variant.id);
        } else if (
          variant.status === CampaignStatus.DRAFT ||
          variant.status === CampaignStatus.SCHEDULED
        ) {
          await enqueueCampaign(variant.id);
        }
      }
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "CampaignExperiment",
        resourceId: variants[0]?.abTestGroupId ?? req.params.id,
        newValues: {
          dispatchedVariantIds: variants.map((variant) => variant.id),
        },
        ...extractRequestMeta(req),
      });
      res.json({
        success: true,
        data: { dispatchedVariantIds: variants.map((variant) => variant.id) },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/experiment/winner",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = z
        .object({
          metric: z.enum(EXPERIMENT_METRICS).default("READ_RATE"),
          variantId: z.enum(["A", "B"]).optional(),
        })
        .parse(req.body);
      const result = await selectCampaignExperimentWinner({
        tenantId: req.tenantId!,
        campaignId: req.params.id,
        metric: body.metric,
        variantId: body.variantId,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "CampaignExperiment",
        resourceId: result.groupId,
        newValues: {
          metric: body.metric,
          selectedWinnerId: result.selectedWinnerId,
          manualVariant: body.variantId ?? null,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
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
        include: { template: { select: { status: true, bodyText: true, templateType: true, offer: true, buttons: true, category: true, headerType: true, headerMediaUrl: true } } },
      });
      if (!campaign) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
      }
      if (readCampaignRecurrence(campaign.runEvery)) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Repeating broadcasts send only on their scheduled dates.");
      }
      if (campaign.type !== CampaignType.REVIEW_REQUEST) {
        const audience = parseAudience(campaign.targetContacts);
        const issue = campaignTemplateIssue(campaign.template, audience.bodyParams, (campaign.templateOffer as OfferValues | null) ?? null);
        if (issue) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issue);
        campaignLocationHeader(campaign.template, audience.headerLocation);
        await requireCampaignGif(req.tenantId!, campaign.template, audience.headerMediaUrl);
      }
      // The worker claims the campaign atomically if this send races its schedule.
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

router.post(
  "/:id/stop-schedule",
  requirePermission(Permissions.CAMPAIGN_SEND),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await stopCampaignSchedule({
        campaignId: req.params.id,
        tenantId: req.tenantId!,
        userId: req.userId!,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { status: CampaignStatus.PAUSED } });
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
      if (readCampaignRecurrence(campaign.runEvery)) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Stop future runs to keep this broadcast's history.");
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
  bodyParams: bodyParamsSchema,
  headerLocation: campaignHeaderLocationSchema.optional(),
  scheduledFor: scheduledForSchema,
});

// POST /api/v1/campaigns/:id/retarget
router.post(
  "/:id/retarget",
  requirePermission(Permissions.CAMPAIGN_CREATE),
  requireCampaignSchedule,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = retargetSchema.parse(req.body);
      await assertCampaignQuota(req.tenantId!);

      const source = await prisma.campaign.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true, name: true, type: true, templateId: true, targetContacts: true },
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
      const sourceAudience = templateId === source.templateId ? parseAudience(source.targetContacts) : undefined;
      const bodyParams = body.bodyParams ?? sourceAudience?.bodyParams;
      const headerLocation = body.headerLocation ?? sourceAudience?.headerLocation;
      const gifHeaderUrl = campaignUsesNativeGif(template) ? sourceAudience?.headerMediaUrl : undefined;
      const issue = campaignTemplateIssue(template, bodyParams);
      if (issue) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issue);
      campaignLocationHeader(template, headerLocation);
      await requireCampaignGif(req.tenantId!, template, gifHeaderUrl);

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
        content: renderCampaignTemplateBody(template.bodyText, bodyParams),
        heuristicsOnly: true,
      });

      const scheduledFor = body.scheduledFor
        ? new Date(body.scheduledFor)
        : null;
      const campaign = await prisma.campaign.create({
        data: {
          tenantId: req.tenantId!,
          name:
            body.name ??
            `${source.name} — retarget (${body.states.join(", ")})`,
          description: `Re-broadcast to ${source.name} recipients in state: ${body.states.join(", ")}.`,
          type: source.type,
          status: scheduledFor
            ? CampaignStatus.SCHEDULED
            : CampaignStatus.DRAFT,
          templateId: template.id,
          targetContacts: JSON.stringify({
            contactIds: audience.contactIds,
            bodyParams,
            ...(headerLocation && { headerLocation }),
            ...(gifHeaderUrl && { headerMediaUrl: gifHeaderUrl }),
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
