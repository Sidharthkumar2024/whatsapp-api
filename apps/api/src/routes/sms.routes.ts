// ============================================================================
// SMS gateway — tenant-scoped config + send + log. Gated by TEAM_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { Prisma, prisma } from "@nexaflow/db";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { cancelSmsSchedule, listSmsSchedules, scheduleSms } from "../services/smsSchedule.service";
import { extractRequestMeta, logAudit, type AuditAction } from "../services/audit.service";
import {
  SMS_PROVIDERS,
  broadcastToSegment,
  getConfig,
  listMessages,
  sendSms,
  upsertConfig,
} from "../services/sms.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.TEAM_MANAGE));

const configSchema = z.object({
  provider: z.enum(SMS_PROVIDERS).optional(),
  senderId: z.string().trim().max(40).nullable().optional(),
  apiKey: z.string().trim().max(200).nullable().optional(),
  apiSecret: z.string().trim().max(200).nullable().optional(),
  baseUrl: z.string().trim().url().max(300).nullable().optional(),
  enabled: z.boolean().optional(),
});

const sendSchema = z.object({
  to: z.string().trim().min(5).max(20),
  body: z.string().trim().min(1).max(1600),
  clientRequestId: z.string().uuid().optional(),
});

const broadcastSchema = z.object({
  segmentId: z.string().min(1),
  body: z.string().trim().min(1).max(1600),
});
const templateSchema = z.object({ name: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(1600) }).strict();
const scheduleSchema = z.object({ to: z.string().trim().min(5).max(25).optional(), segmentId: z.string().min(1).optional(), body: z.string().trim().min(1).max(1600), scheduledAt: z.string().datetime({ offset: true }), clientRequestId: z.string().uuid() }).strict().refine(value => Boolean(value.to) !== Boolean(value.segmentId), "Choose one recipient or one segment.");
const audit = (req: RequestWithAuth, action: AuditAction, resource: string, id?: string) => logAudit({ tenantId: req.tenantId!, userId: req.userId!, action, resource, resourceId: id, ...extractRequestMeta(req) });
const templateError = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" ? new ApiError(ErrorCodes.CONFLICT, 409, "An SMS template with that name already exists.") : error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025" ? new ApiError(ErrorCodes.NOT_FOUND, 404, "SMS template not found.") : error;

router.get("/templates", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await prisma.smsTemplate.findMany({ where: { tenantId: req.tenantId! }, select: { id: true, name: true, body: true, updatedAt: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 200 }) }); } catch (error) { next(error); }
});
router.post("/templates", async (req: RequestWithAuth, res, next) => {
  try { const data = await prisma.smsTemplate.create({ data: { tenantId: req.tenantId!, ...templateSchema.parse(req.body) }, select: { id: true, name: true, body: true, updatedAt: true } }); await audit(req, "CREATE", "SmsTemplate", data.id); res.status(201).json({ success: true, data }); } catch (error) { next(templateError(error)); }
});
router.patch("/templates/:id", async (req: RequestWithAuth, res, next) => {
  try { const data = await prisma.smsTemplate.update({ where: { id: req.params.id, tenantId: req.tenantId! }, data: templateSchema.parse(req.body), select: { id: true, name: true, body: true, updatedAt: true } }); await audit(req, "UPDATE", "SmsTemplate", data.id); res.json({ success: true, data }); } catch (error) { next(templateError(error)); }
});
router.delete("/templates/:id", async (req: RequestWithAuth, res, next) => {
  try { const data = await prisma.smsTemplate.delete({ where: { id: req.params.id, tenantId: req.tenantId! }, select: { id: true } }); await audit(req, "DELETE", "SmsTemplate", data.id); res.json({ success: true, data: null }); } catch (error) { next(templateError(error)); }
});
router.get("/schedules", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await listSmsSchedules(req.tenantId!) }); } catch (error) { next(error); }
});
router.post("/schedules", requirePermission(Permissions.CAMPAIGN_SEND), requireFeature("campaigns"), async (req: RequestWithAuth, res, next) => {
  try { const body = scheduleSchema.parse(req.body); const result = await scheduleSms({ ...body, scheduledAt: new Date(body.scheduledAt), tenantId: req.tenantId!, requestedByUserId: req.userId! }); await audit(req, "CREATE", "SmsSchedule", body.clientRequestId); res.status(201).json({ success: true, data: result }); } catch (error) { next(error); }
});
router.post("/messages/:id/cancel", async (req: RequestWithAuth, res, next) => {
  try { await cancelSmsSchedule(req.tenantId!, req.params.id); await audit(req, "UPDATE", "SmsSchedule", req.params.id); res.json({ success: true, data: null }); } catch (error) { next(error); }
});

router.get("/config", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getConfig(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/config", auditAfter("UPDATE", "SmsConfig"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = configSchema.parse(req.body);
    res.json({ success: true, data: await upsertConfig(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.post("/send", requirePermission(Permissions.CAMPAIGN_SEND), requireFeature("campaigns"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = sendSchema.parse(req.body);
    const msg = await sendSms({ tenantId: req.tenantId!, to: body.to, body: body.body, requestedByUserId: req.userId!, ...(body.clientRequestId ? { requestKey: `manual:${body.clientRequestId}` } : {}) });
    await audit(req, "CREATE", "SmsMessage", msg.id);
    res.status(201).json({ success: true, data: msg });
  } catch (err) {
    next(err);
  }
});

router.post("/broadcast", auditAfter("CREATE", "SmsBroadcast"), requirePermission(Permissions.CAMPAIGN_SEND), requireFeature("campaigns"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { segmentId, body } = broadcastSchema.parse(req.body);
    const result = await broadcastToSegment(req.tenantId!, segmentId, body, req.userId!);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get("/messages", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listMessages(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

export default router;
