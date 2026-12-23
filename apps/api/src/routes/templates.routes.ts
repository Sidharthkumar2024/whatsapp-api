import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus, Permissions, TemplateStatus, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import {
  generateWhatsAppTemplate,
  predictTemplateApproval,
  runTenantLlmJson,
} from "../services/ai.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  HEADER_TYPES,
  isTemplateMediaHeader,
  normalizeHeaderType,
  normalizeTemplateType,
  normalizeCatalogFormat,
  validateTemplateButtons,
  validateCarousel,
  assertTemplateContentPolicy,
  isAuthenticationTemplate,
  buildMetaTemplatePayload,
  mapMetaTemplateStatus,
  variableNumbers,
  AWAITING_META_TEMPLATE_CONFIRMATION as AWAITING_META_CONFIRMATION,
} from "../services/whatsappTemplate.service";
import { syncTemplatesFromMeta } from "../services/whatsappTemplateSync.service";
import { LTO_LIMITS, LTO_TYPE, validateOfferTemplate } from "../services/limitedTimeOffer";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { getTenantFeatures } from "../services/features.service";
import { listTemplateStarters } from "../services/templateStarter.service";
import { prepareMetaTemplateMedia } from "../services/templateMedia.service";
import { canUseNativeGifTemplates } from "../services/whatsapp/metaMarketingMessages";
import { isChatRestricted } from "../services/conversationAccess";

const router = Router();
router.use(requireAuth, requireTenantScope);

const createSchema = z.object({
  name: z.string().min(1).max(512).regex(/^[a-z0-9_]+$/, "Template name must be lowercase letters, digits, or underscores"),
  // Meta's three buckets. OTP/ACCOUNT_UPDATE are legacy aliases mapped below.
  category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION", "OTP", "ACCOUNT_UPDATE"]),
  // Composer sub-type within the category (defaults to CUSTOM if omitted).
  templateType: z.enum(["CUSTOM", "CATALOGUE", "FLOWS", "ORDER_DETAILS", "CAROUSEL", "OTP", "LIMITED_TIME_OFFER"]).optional(),
  // Limited-time offer templates only (ADR-075).
  offer: z.object({ text: z.string().max(16), hasExpiration: z.boolean().optional() }).optional(),
  catalogFormat: z.enum(["CATALOG_MESSAGE", "MPM"]).optional(),
  language: z.string().min(2).max(10).default("en_US"),
  headerType: z.enum(HEADER_TYPES).optional(),
  headerText: z.string().max(60).optional(),
  headerMediaUrl: z.string().url().max(2000).optional(),
  bodyText: z.string().min(1).max(1024),
  footerText: z.string().max(60).optional(),
  buttons: z.array(z.record(z.string(), z.unknown())).max(10).optional(),
  carousel: z.array(z.record(z.string(), z.unknown())).max(10).optional(),
  samples: z
    .object({
      body: z.array(z.string()).max(20).optional(),
      header: z.string().max(200).optional(),
      authentication: z.object({
        addSecurityRecommendation: z.boolean(),
        codeExpirationMinutes: z.number().int().min(1).max(90).optional(),
      }).strict().optional(),
    })
    .optional(),
});

// Legacy category aliases → Meta buckets, so older callers keep working.
const CATEGORY_ALIASES: Record<string, string> = { OTP: "AUTHENTICATION", ACCOUNT_UPDATE: "UTILITY" };
const noPendingSubmission: Prisma.WhatsAppTemplateWhereInput = {
  OR: [{ approvalReason: null }, { approvalReason: { not: AWAITING_META_CONFIRMATION } }],
};
const writableDraft = {
  status: TemplateStatus.DRAFT,
  metaTemplateId: null,
  ...noPendingSubmission,
};

async function createLanguageDraft(data: Prisma.WhatsAppTemplateUncheckedCreateInput) {
  try {
    return await prisma.$transaction(async (tx) => {
      const dup = await tx.whatsAppTemplate.findFirst({
        where: { tenantId: data.tenantId, name: data.name, language: data.language }, select: { id: true },
      });
      if (dup) throw new ApiError(ErrorCodes.CONFLICT, 409, "This template already exists in that language.");
      return tx.whatsAppTemplate.create({ data });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Templates changed concurrently. Reload and try again.");
    }
    throw error;
  }
}

router.get("/starters", requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD), async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "private, no-store").json({ success: true, data: await listTemplateStarters(true) });
  } catch (error) {
    next(error);
  }
});

router.get(
  "/performance",
  requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD),
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      if (isChatRestricted(req.userRole, req.customRole)) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Workspace-wide template performance requires access to all conversations.");
      }
      const tenantId = req.tenantId!;
      // Some automated sends attach to a conversation on another receiving
      // number. Aggregate the workspace's recorded links, never infer a
      // template from a message's text or a conversation's number.
      const groups = await prisma.message.groupBy({
        by: ["templateId", "status"],
        where: {
          direction: MessageDirection.OUTBOUND,
          conversation: { tenantId },
          template: { tenantId },
          status: { in: [MessageStatus.SENT, MessageStatus.DELIVERED, MessageStatus.READ, MessageStatus.FAILED] },
        },
        _count: { _all: true },
      });
      const byTemplate = new Map<string, {
        templateId: string; attempts: number; sent: number; delivered: number; read: number; failed: number;
      }>();
      for (const { templateId, status, _count } of groups) {
        if (!templateId) continue;
        const totals = byTemplate.get(templateId) ?? { templateId, attempts: 0, sent: 0, delivered: 0, read: 0, failed: 0 };
        totals.attempts += _count._all;
        if (status === MessageStatus.FAILED) {
          totals.failed += _count._all;
        } else {
          totals.sent += _count._all;
          if (status === MessageStatus.DELIVERED || status === MessageStatus.READ) totals.delivered += _count._all;
          if (status === MessageStatus.READ) totals.read += _count._all;
        }
        byTemplate.set(templateId, totals);
      }
      res.set("Cache-Control", "private, no-store").json({ success: true, data: [...byTemplate.values()] });
    } catch (error) {
      next(error);
    }
  },
);

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.whatsAppTemplate.findMany({
      where: { tenantId: req.tenantId },
      orderBy: { createdAt: "desc" },
    });
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      // Enforce Meta's authoring policy (variable numbering, footer/header
      // variable rules, etc.) so we reject locally what Meta would reject.
      const headerType = normalizeHeaderType(body.headerType ?? (body.headerText ? "TEXT" : "NONE"));
      assertTemplateContentPolicy({ ...body, headerType });
      const buttons = validateTemplateButtons(body.buttons);
      const category = CATEGORY_ALIASES[body.category] ?? body.category;
      const authentication = isAuthenticationTemplate(category, body.templateType);
      if (body.samples?.authentication && category !== "AUTHENTICATION") {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "OTP settings require an Authentication template.");
      }
      if (body.templateType === "OTP" && category !== "AUTHENTICATION") {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "OTP templates require the Authentication category.");
      }
      const templateType = authentication ? "OTP" : normalizeTemplateType(body.templateType);
      if (headerType === "LOCATION" && (templateType !== "CUSTOM" || !["MARKETING", "UTILITY"].includes(category))) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Location headers are available on Standard Marketing and Utility templates.");
      }
      if (headerType === "GIF" && (templateType !== "CUSTOM" || category !== "MARKETING")) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF headers are available on Standard Marketing templates.");
      }
      const carousel = validateCarousel(body.carousel);
      // catalogFormat only meaningful for Catalogue templates.
      const catalogFormat = templateType === "CATALOGUE" ? normalizeCatalogFormat(body.catalogFormat) : null;
      const offer = templateType === LTO_TYPE
        ? validateOfferTemplate({ category, headerType, bodyText: body.bodyText, footerText: body.footerText, buttons, offer: body.offer })
        : null;
      const template = await createLanguageDraft({
        tenantId: req.tenantId!,
        name: body.name,
        category,
        templateType,
        catalogFormat,
        language: body.language,
        headerType,
        headerText: headerType === "TEXT" ? body.headerText : null,
        headerMediaUrl: isTemplateMediaHeader(headerType) ? body.headerMediaUrl ?? null : null,
        bodyText: body.bodyText,
        footerText: body.footerText,
        buttons: buttons.length ? (buttons as unknown as object) : undefined,
        carousel: carousel.length ? (carousel as unknown as object) : undefined,
        offer: offer ? (offer as unknown as object) : undefined,
        samples: body.samples && (body.samples.body?.length || body.samples.header || body.samples.authentication)
          ? (body.samples as unknown as object)
          : undefined,
        status: TemplateStatus.DRAFT,
        variants: [],
      });
      await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "WhatsAppTemplate", resourceId: template.id, ...extractRequestMeta(req) });
      res.status(201).json({ success: true, data: template });
    } catch (err) {
      next(err);
    }
  },
);

const updateDraftSchema = createSchema.pick({ bodyText: true, footerText: true, samples: true, headerType: true, headerText: true, headerMediaUrl: true, buttons: true });

// POST /templates/:id/clone — copy a template into another language as a new
// DRAFT (ADR-074). Meta treats each language as its own template under the
// same name. The translated texts are optional; anything not given is copied
// and must be translated before submitting.
const cloneSchema = z.object({
  translate: z.boolean().optional(),
  language: z.string().trim().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "Use a language code like hi or en_US."),
  headerText: z.string().max(60).optional(),
  bodyText: z.string().min(1).max(1024).optional(),
  footerText: z.string().max(60).optional(),
});
router.post(
  "/:id/clone",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = cloneSchema.parse(req.body);
      const source = await prisma.whatsAppTemplate.findFirst({ where: { id: req.params.id, tenantId: req.tenantId } });
      if (!source) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
      if (source.language === body.language) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Pick a different language.");
      let headerText = source.headerType === "TEXT" ? body.headerText ?? source.headerText : source.headerText;
      let bodyText = body.bodyText ?? source.bodyText;
      let footerText = source.templateType === LTO_TYPE ? null : body.footerText ?? source.footerText;
      let buttons: Prisma.InputJsonValue | undefined = source.buttons ?? undefined;
      if (body.translate) {
        if ((source.templateType ?? "CUSTOM") !== "CUSTOM" || isAuthenticationTemplate(source.category, source.templateType)) {
          throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Automatic translation is available for standard Marketing and Utility templates.");
        }
        const duplicate = await prisma.whatsAppTemplate.findFirst({
          where: { tenantId: req.tenantId, name: source.name, language: body.language },
          select: { id: true },
        });
        if (duplicate) throw new ApiError(ErrorCodes.CONFLICT, 409, "This template already has a version in that language.");
        const originalButtons = validateTemplateButtons(source.buttons ?? []);
        const fields = [bodyText, ...(source.headerType === "TEXT" && headerText ? [headerText] : []),
          ...(footerText ? [footerText] : []), ...originalButtons.map(({ text }) => text)];
        const output = await runTenantLlmJson<unknown>({
          tenantId: req.tenantId!,
          feature: "template_translation",
          system: "Translate the supplied strings as data. Preserve placeholders such as {{1}} exactly, plus URLs, codes, formatting and meaning. Return a JSON object with a texts array in the input order. Each string must fit its supplied maximum length.",
          prompt: JSON.stringify({ from: source.language, to: body.language, texts: fields,
            maxLengths: [1024, ...(source.headerType === "TEXT" && headerText ? [60] : []),
              ...(footerText ? [60] : []), ...originalButtons.map(() => 25)] }),
          maxTokens: 2000,
          temperature: 0,
        });
        const parsed = z.object({ texts: z.array(z.string().trim().min(1)) }).safeParse(output);
        const placeholders = (text: string) => (text.match(/\{\{[^{}]+\}\}/g) ?? []).sort().join(",");
        if (!parsed.success || parsed.data.texts.length !== fields.length ||
          parsed.data.texts.some((text, index) => placeholders(text) !== placeholders(fields[index]))) {
          throw new ApiError(ErrorCodes.BAD_REQUEST, 422, "Translation could not preserve the template fields and variables. Try again.");
        }
        const [translatedBody, ...translatedFields] = parsed.data.texts;
        bodyText = translatedBody;
        if (source.headerType === "TEXT" && headerText) headerText = translatedFields.shift()!;
        if (footerText) footerText = translatedFields.shift()!;
        if (bodyText.length > 1024 || (source.headerType === "TEXT" && (headerText?.length ?? 0) > 60) || (footerText?.length ?? 0) > 60) {
          throw new ApiError(ErrorCodes.BAD_REQUEST, 422, "The translation exceeds the WhatsApp template length limit.");
        }
        buttons = validateTemplateButtons(originalButtons.map((button, index) => ({
          ...button, text: translatedFields[index],
        }))) as unknown as Prisma.InputJsonValue;
      }
      if (source.templateType === LTO_TYPE && bodyText.length > LTO_LIMITS.body) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `The offer message must be ${LTO_LIMITS.body} characters or fewer.`);
      assertTemplateContentPolicy({ headerType: normalizeHeaderType(source.headerType ?? "NONE"), headerText, bodyText, footerText });
      const template = await createLanguageDraft({
        tenantId: req.tenantId!,
        name: source.name,
        category: source.category,
        templateType: source.templateType,
        catalogFormat: source.catalogFormat,
        language: body.language,
        headerType: source.headerType,
        headerText,
        headerMediaUrl: source.headerMediaUrl,
        bodyText,
        footerText,
        buttons,
        carousel: source.carousel ?? undefined,
        offer: source.offer ?? undefined,
        samples: source.samples ?? undefined,
        status: TemplateStatus.DRAFT,
        variants: [],
      });
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "WhatsAppTemplate", resourceId: template.id,
        newValues: { clonedFrom: source.id, language: body.language }, ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: template });
    } catch (err) {
      next(err);
    }
  },
);

router.patch("/:id", requirePermission(Permissions.TEMPLATE_SUBMIT), async (req: RequestWithAuth, res, next) => {
  try {
    const body = updateDraftSchema.parse(req.body);
    const where = { id: req.params.id, tenantId: req.tenantId! };
    const current = await prisma.whatsAppTemplate.findFirst({ where });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
    if (current.status !== TemplateStatus.DRAFT || current.metaTemplateId || current.approvalReason === AWAITING_META_CONFIRMATION) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Only a local draft can be edited. Refresh to check its latest status.");
    }
    const authentication = isAuthenticationTemplate(current.category, current.templateType);
    if (body.samples?.authentication && !authentication) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "OTP settings require an Authentication template.");
    }
    const standard = !authentication && (current.templateType ?? "CUSTOM") === "CUSTOM";
    const headerType = body.headerType;
    if (!standard && (headerType !== undefined || body.buttons !== undefined || body.headerText !== undefined || body.headerMediaUrl !== undefined)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Header and button editing is available on Standard drafts.");
    }
    if (headerType === "GIF" && current.category !== "MARKETING") {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF headers are available on Standard Marketing templates.");
    }
    const header = headerType !== undefined ? {
      headerType,
      headerText: headerType === "TEXT" ? body.headerText ?? null : null,
      headerMediaUrl: isTemplateMediaHeader(headerType) ? body.headerMediaUrl ?? null : null,
    } : {};
    const buttons = body.buttons === undefined ? undefined : validateTemplateButtons(body.buttons);
    assertTemplateContentPolicy({ ...current, ...body, ...header });
    if (current.templateType === LTO_TYPE) {
      if ((body.bodyText ?? current.bodyText).length > LTO_LIMITS.body) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `The offer message must be ${LTO_LIMITS.body} characters or fewer.`);
      if (body.footerText?.trim()) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Limited-time offers can't have a footer.");
    }
    const existingSamples = current.samples && typeof current.samples === "object" && !Array.isArray(current.samples)
      ? current.samples : {};
    const samples = authentication
      ? { ...existingSamples, ...body.samples }
      : body.samples ?? {};
    const saved = await prisma.whatsAppTemplate.updateMany({
      where: { ...where, ...writableDraft, updatedAt: current.updatedAt },
      data: {
        ...header,
        ...(buttons !== undefined && { buttons: buttons as unknown as Prisma.InputJsonValue }),
        bodyText: body.bodyText,
        footerText: authentication && body.footerText === undefined ? current.footerText : body.footerText || null,
        samples,
        approvalReason: null,
      },
    });
    if (saved.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Only a local draft can be edited. Refresh to check its latest status.");
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WhatsAppTemplate", resourceId: current.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: await prisma.whatsAppTemplate.findFirstOrThrow({ where }) });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Sync: pull the tenant's message templates from Meta and upsert them locally
// (matches the reference "Sync Templates" button). Upserts by (name, language)
// so re-running keeps statuses fresh without creating duplicates.
// ---------------------------------------------------------------------------
router.post(
  "/sync",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await syncTemplatesFromMeta(req.tenantId!);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppTemplate",
        resourceId: "sync",
        newValues: result,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Submit a draft template to Meta for approval. Builds the components payload,
// POSTs it to {wabaId}/message_templates, then records the Meta template id +
// SUBMITTED status (or stores the rejection reason on failure).
// ---------------------------------------------------------------------------
router.post(
  "/:id/submit",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const template = await prisma.whatsAppTemplate.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!template) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found in tenant scope.");
      }
      if (template.status !== TemplateStatus.DRAFT || template.metaTemplateId) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Only a local draft can be submitted. Create a new draft for a rejected Meta template.");
      }
      validateTemplateButtons(template.buttons);
      validateCarousel(template.carousel);
      const samples = template.samples as { body?: unknown; header?: unknown } | null;
      const bodyVariables = variableNumbers(template.bodyText);
      if (!isAuthenticationTemplate(template.category, template.templateType) && bodyVariables.some((_, index) => {
        const example: unknown = Array.isArray(samples?.body) ? samples.body[index] : undefined;
        return typeof example !== "string" || !example.trim();
      })) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Provide an example for each body variable before submitting to Meta.");
      }
      if (template.headerType === "TEXT" && variableNumbers(template.headerText ?? "").length > 0 &&
          (typeof samples?.header !== "string" || !samples.header.trim())) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Provide an example for the header variable before submitting to Meta.");
      }
      const tenant = await prisma.tenant.findUnique({
        where: { id: req.tenantId! },
        select: { wabaId: true, wabaPhoneNumber: true, wabaAccessToken: true },
      });
      if (!tenant?.wabaId || !tenant?.wabaAccessToken) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Connect your WhatsApp Business account (WABA ID + access token) before submitting templates.",
        );
      }
      const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
      if (!accessToken) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "WhatsApp access token failed to decrypt.");
      }

      if (normalizeHeaderType(template.headerType) === "GIF") {
        if (normalizeTemplateType(template.templateType) !== "CUSTOM" || template.category !== "MARKETING") {
          throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF headers are available on Standard Marketing templates.");
        }
        if (!await canUseNativeGifTemplates(req.tenantId!, { phoneNumberId: tenant.wabaPhoneNumber ?? undefined, accessToken })) {
          throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This WhatsApp account is not enabled for native GIF templates through Marketing Messages.");
        }
      }

      const payload = buildMetaTemplatePayload(await prepareMetaTemplateMedia(template, req.tenantId!, accessToken));
      const scope = { id: template.id, tenantId: req.tenantId! };
      const claim = await prisma.whatsAppTemplate.updateMany({
        where: { ...scope, ...writableDraft, updatedAt: template.updatedAt },
        data: { approvalReason: AWAITING_META_CONFIRMATION },
      });
      if (claim.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Template changed or is awaiting Meta confirmation. Refresh or sync before retrying.");
      const url = `${META_GRAPH_BASE}/${tenant.wabaId}/message_templates`;
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      const data = (await response?.json().catch(() => null)) as {
        id?: string;
        status?: string;
        error?: { message?: string; error_user_msg?: string };
      } | null;
      const claimed = { ...scope, status: TemplateStatus.DRAFT, approvalReason: AWAITING_META_CONFIRMATION };
      if (!response || response.status === 408 || response.status >= 500) {
        throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, AWAITING_META_CONFIRMATION);
      }
      if (!response.ok || data?.error) {
        const message = data?.error?.error_user_msg ?? data?.error?.message ?? `Meta Graph API returned HTTP ${response.status}.`;
        await prisma.whatsAppTemplate.updateMany({
          where: claimed,
          data: { approvalReason: message },
        });
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
      }
      if (typeof data?.id !== "string" || !data.id.trim()) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, AWAITING_META_CONFIRMATION);

      const mappedStatus = mapMetaTemplateStatus(data.status);
      await prisma.whatsAppTemplate.updateMany({
        where: claimed,
        data: {
          metaTemplateId: data.id,
          status: mappedStatus === "DRAFT" ? TemplateStatus.SUBMITTED : mappedStatus,
          approvalReason: null,
        },
      });
      const updated = await prisma.whatsAppTemplate.findFirstOrThrow({ where: scope });
      if (updated.metaTemplateId !== data.id) throw new ApiError(ErrorCodes.CONFLICT, 409, "Template changed during submission. Sync from Meta to verify the result.");

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "WhatsAppTemplate",
        resourceId: template.id,
        newValues: { submittedToMeta: true, metaTemplateId: data.id, status: updated.status },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Delete a template — removes it from Meta (by name, if it was pushed there
// and the WABA is connected) and then deletes the local row.
// ---------------------------------------------------------------------------
router.delete(
  "/:id",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const template = await prisma.whatsAppTemplate.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!template) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found in tenant scope.");
      }

      // If it reached Meta and the WABA is connected, delete it there first so
      // we don't orphan an approved template the tenant can no longer see.
      if (template.metaTemplateId) {
        const tenant = await prisma.tenant.findUnique({
          where: { id: req.tenantId! },
          select: { wabaId: true, wabaAccessToken: true },
        });
        const accessToken = tenant?.wabaAccessToken ? decryptTokenIfNeeded(tenant.wabaAccessToken) : null;
        if (tenant?.wabaId && accessToken) {
          const query = new URLSearchParams({ hsm_id: template.metaTemplateId, name: template.name });
          const url = `${META_GRAPH_BASE}/${tenant.wabaId}/message_templates?${query}`;
          const response = await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) });
          if (!response.ok) {
            const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
            throw new ApiError(
              ErrorCodes.BAD_REQUEST,
              502,
              data.error?.message ?? `Meta template delete failed (HTTP ${response.status}).`,
            );
          }
        }
      }

      const deleted = await prisma.whatsAppTemplate.deleteMany({
        where: { id: template.id, tenantId: req.tenantId!, metaTemplateId: template.metaTemplateId, ...noPendingSubmission },
      });
      if (deleted.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Template changed or is awaiting Meta confirmation. Sync from Meta before deleting.");
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "WhatsAppTemplate",
        resourceId: template.id,
        oldValues: { name: template.name, status: template.status },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: { id: template.id } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// T-055: AI-assisted template generation + approval prediction.
//
// /ai/generate    -> stateless. Returns up to 3 variants the operator
//                    can copy into the create form. Does NOT persist
//                    anything — generation is cheap to iterate, the
//                    operator decides which variant (if any) to save.
//
// /ai/predict-approval -> two modes:
//                    1) Given a templateId, score it AND persist the
//                       score to aiScoreApprovalChance.
//                    2) Given raw fields (no id), score without
//                       persisting — used inside the "create" form
//                       before the row exists.
// ---------------------------------------------------------------------------

const generateSchema = z.object({
  industry: z.string().trim().min(1).max(80),
  goal: z.string().trim().min(1).max(200),
  language: z.string().trim().min(2).max(10).optional(),
  category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]).optional(),
  tone: z.string().trim().max(80).optional(),
  samples: z.array(z.string()).max(5).optional(),
  placeholders: z.array(z.string()).max(10).optional(),
});

async function templateGenerationEnabled(tenantId: string): Promise<boolean> {
  const subscription = await prisma.subscription.findFirst({
    where: { tenantId, status: "ACTIVE" },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { plan: { select: { creativeStudioEnabled: true } } },
  });
  return Boolean(subscription?.plan.creativeStudioEnabled && (await getTenantFeatures(tenantId)).aiStudio);
}

router.get("/ai/capabilities", requirePermission(Permissions.TEMPLATE_SUBMIT), async (req: RequestWithAuth, res, next) => {
  try {
    const generationEnabled = await templateGenerationEnabled(req.tenantId!);
    res.set("Cache-Control", "private, no-store").json({ success: true, data: { generationEnabled } });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/ai/generate",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      if (!await templateGenerationEnabled(req.tenantId!)) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "AI template generation is available on plans with AI Studio.");
      }
      const body = generateSchema.parse(req.body);
      const variants = await generateWhatsAppTemplate(req.tenantId!, body);
      res.json({ success: true, data: { variants } });
    } catch (err) {
      next(err);
    }
  },
);

const predictSchema = z.union([
  // Mode 1: score an existing template (persists the score).
  z.object({
    templateId: z.string().min(1),
  }),
  // Mode 2: score raw fields (no persistence).
  z.object({
    category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]),
    language: z.string().trim().min(2).max(10).optional(),
    headerText: z.string().trim().max(60).nullable().optional(),
    bodyText: z.string().trim().min(1).max(1024),
    footerText: z.string().trim().max(60).nullable().optional(),
  }),
]);

router.post(
  "/ai/predict-approval",
  requirePermission(Permissions.TEMPLATE_SUBMIT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = predictSchema.parse(req.body);
      let categoryForScoring: "MARKETING" | "UTILITY" | "AUTHENTICATION";
      let headerText: string | null | undefined;
      let bodyText: string;
      let footerText: string | null | undefined;
      let language: string | undefined;
      let persistTo: string | null = null;

      if ("templateId" in body) {
        const tmpl = await prisma.whatsAppTemplate.findFirst({
          where: { id: body.templateId, tenantId: req.tenantId },
        });
        if (!tmpl) {
          throw new ApiError(
            ErrorCodes.NOT_FOUND,
            404,
            "Template not found in tenant scope.",
          );
        }
        // The schema column is loose String; map common values to the
        // ai.service union and refuse anything we can't score.
        const upper = tmpl.category.toUpperCase();
        if (
          upper !== "MARKETING" &&
          upper !== "UTILITY" &&
          upper !== "AUTHENTICATION"
        ) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            `Template category "${tmpl.category}" is not scorable. Allowed: MARKETING, UTILITY, AUTHENTICATION.`,
          );
        }
        categoryForScoring = upper;
        headerText = tmpl.headerText;
        bodyText = tmpl.bodyText;
        footerText = tmpl.footerText;
        language = tmpl.language;
        persistTo = tmpl.id;
      } else {
        categoryForScoring = body.category;
        headerText = body.headerText;
        bodyText = body.bodyText;
        footerText = body.footerText;
        language = body.language;
      }

      const result = await predictTemplateApproval(req.tenantId!, {
        category: categoryForScoring,
        language,
        headerText,
        bodyText,
        footerText,
      });

      if (persistTo) {
        await prisma.whatsAppTemplate.update({
          where: { id: persistTo },
          data: { aiScoreApprovalChance: result.score },
        });
        // Audit-log the score so a tenant can see who ran predictions
        // and when (useful when an approval is contested later).
        await logAudit({
          tenantId: req.tenantId!,
          userId: req.userId!,
          action: "UPDATE",
          resource: "WhatsAppTemplate",
          resourceId: persistTo,
          newValues: {
            aiScoreApprovalChance: result.score,
            aiPredictVerdict: result.verdict,
          },
          ...extractRequestMeta(req),
        });
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
