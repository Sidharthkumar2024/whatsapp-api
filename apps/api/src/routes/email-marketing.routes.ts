// ============================================================================
// Email marketing — saved templates and broadcasts. Gated by TEAM_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, emailDesignSchema, emailDesignText, renderEmailDesign, emailDesignBelongsToTenant } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { activateEmailCampaign, cancelEmailCampaign, createEmailCampaign, getEmailCampaign, listEmailCampaigns } from "../services/emailCampaign.service";
import { requireFeature } from "../services/features.service";
import { extractRequestMeta, logAudit, type AuditAction } from "../services/audit.service";
import { getMarketingEmailReadiness } from "../services/email.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

router.get("/readiness", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await getMarketingEmailReadiness(req.tenantId!) }); }
  catch (error) { next(error); }
});

// Shared currently resolves Zod 3, while the API uses Zod 4. Validate across the
// package boundary without nesting incompatible Zod runtime instances.
const designSchema = z.unknown().transform((input, context) => {
  const parsed = emailDesignSchema.safeParse(input);
  if (!parsed.success) { context.addIssue({ code: "custom", message: parsed.error.issues[0]?.message ?? "Invalid email design." }); return z.NEVER; }
  return parsed.data;
});

const emailContent = {
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20000),
};
const broadcastSchema = z.object({
  segmentId: z.string().min(1),
  ...emailContent,
  design: designSchema.nullable().optional(),
  clientRequestId: z.string().uuid().optional(),
});
const campaignSchema = broadcastSchema.extend({ mode: z.enum(["DRAFT", "SEND", "SCHEDULE"]), scheduledAt: z.string().datetime({ offset: true }).optional(), clientRequestId: z.string().uuid() }).strict();
const templateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  ...emailContent,
  design: designSchema.nullable().optional(),
}).strict();
const templateUpdateSchema = templateSchema.partial().refine(input => Object.keys(input).length > 0, "Provide a template field to update.");

const templateSummary = { id: true, name: true, subject: true, updatedAt: true } as const;
const templateDetail = { ...templateSummary, body: true, design: true } as const;
function templateData(input: z.infer<typeof templateUpdateSchema>, tenantId: string) {
  const { design, ...plain } = input;
  if (design && !emailDesignBelongsToTenant(design, tenantId)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Choose an image uploaded by this workspace.");
  if (design) return { ...plain, body: emailDesignText(design), design: design as Prisma.InputJsonValue };
  if (design === null || input.body !== undefined) return { ...plain, design: Prisma.DbNull };
  return plain;
}

function templateWriteError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return new ApiError(ErrorCodes.CONFLICT, 409, "A template with that name already exists.");
    if (error.code === "P2025") return new ApiError(ErrorCodes.NOT_FOUND, 404, "Email template not found.");
  }
  return error;
}

function auditTemplate(req: RequestWithAuth, action: AuditAction, id: string) {
  return logAudit({ tenantId: req.tenantId!, userId: req.userId!, action, resource: "EmailCampaignTemplate", resourceId: id, ...extractRequestMeta(req) });
}

router.get("/templates", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await prisma.emailCampaignTemplate.findMany({
      where: { tenantId: req.tenantId! },
      select: templateSummary,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get("/templates/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await prisma.emailCampaignTemplate.findUnique({
      where: { id: req.params.id, tenantId: req.tenantId! },
      select: templateDetail,
    });
    if (!data) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Email template not found.");
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post("/templates", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const input = templateSchema.parse(req.body);
    const data = await prisma.emailCampaignTemplate.create({
      data: { name: input.name, subject: input.subject, body: input.body, ...templateData(input, req.tenantId!), tenantId: req.tenantId! },
      select: templateDetail,
    });
    await auditTemplate(req, "CREATE", data.id);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(templateWriteError(error));
  }
});

router.patch("/templates/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await prisma.emailCampaignTemplate.update({
      where: { id: req.params.id, tenantId: req.tenantId! },
      data: templateData(templateUpdateSchema.parse(req.body), req.tenantId!),
      select: templateDetail,
    });
    await auditTemplate(req, "UPDATE", data.id);
    res.json({ success: true, data });
  } catch (error) {
    next(templateWriteError(error));
  }
});

router.delete("/templates/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { id } = await prisma.emailCampaignTemplate.delete({
      where: { id: req.params.id, tenantId: req.tenantId! },
      select: { id: true },
    });
    await auditTemplate(req, "DELETE", id);
    res.json({ success: true, data: null });
  } catch (error) {
    next(templateWriteError(error));
  }
});

router.get("/campaigns", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await listEmailCampaigns(req.tenantId!) }); } catch (error) { next(error); }
});
router.get("/campaigns/:id", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await getEmailCampaign(req.tenantId!, req.params.id) }); } catch (error) { next(error); }
});
router.post("/campaigns", requirePermission(Permissions.CAMPAIGN_SEND), requireFeature("campaigns"), async (req: RequestWithAuth, res, next) => {
  try { const body = campaignSchema.parse(req.body); const data = await createEmailCampaign({ ...body, ...(body.scheduledAt ? { scheduledAt: new Date(body.scheduledAt) } : { scheduledAt: undefined }), tenantId: req.tenantId!, requestedByUserId: req.userId! }); await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "EmailMarketingCampaign", resourceId: data.id, ...extractRequestMeta(req) }); res.status(201).json({ success: true, data }); } catch (error) { next(error); }
});
router.post("/campaigns/:id/start", requirePermission(Permissions.CAMPAIGN_SEND), requireFeature("campaigns"), async (req: RequestWithAuth, res, next) => {
  try { const body = z.object({ scheduledAt: z.string().datetime({ offset: true }).optional() }).strict().parse(req.body); const data = await activateEmailCampaign(req.tenantId!, req.params.id, req.userId!, body.scheduledAt ? new Date(body.scheduledAt) : undefined); await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "EmailMarketingCampaign", resourceId: req.params.id, ...extractRequestMeta(req) }); res.json({ success: true, data }); } catch (error) { next(error); }
});
router.post("/campaigns/:id/cancel", requirePermission(Permissions.CAMPAIGN_SEND), async (req: RequestWithAuth, res, next) => {
  try { await cancelEmailCampaign(req.tenantId!, req.params.id); await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "EmailMarketingCampaign", resourceId: req.params.id, ...extractRequestMeta(req) }); res.json({ success: true, data: null }); } catch (error) { next(error); }
});
router.post("/broadcast", auditAfter("CREATE", "EmailCampaign"), requirePermission(Permissions.CAMPAIGN_SEND), requireFeature("campaigns"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = broadcastSchema.parse(req.body);
    const campaign = await createEmailCampaign({ ...body, mode: "SEND", clientRequestId: body.clientRequestId ?? randomUUID(), tenantId: req.tenantId!, requestedByUserId: req.userId! });
    const total = await prisma.emailMarketingDelivery.count({ where: { tenantId: req.tenantId!, campaignId: campaign.id } });
    res.status(201).json({ success: true, data: { campaignId: campaign.id, status: campaign.status, total, queued: total, sent: 0, failed: 0 } });
  } catch (err) {
    next(err);
  }
});

router.post("/preview", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const design = designSchema.parse(req.body?.design);
    if (!emailDesignBelongsToTenant(design, req.tenantId!)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Choose an image uploaded by this workspace.");
    res.set("Cache-Control", "private, no-store").json({ success: true, data: renderEmailDesign(design, { first_name: "Asha", email: "asha@example.test" }, { mediaBaseUrl: process.env.API_URL, preview: process.env.NODE_ENV !== "production" }) });
  } catch (error) { next(error); }
});

export default router;
