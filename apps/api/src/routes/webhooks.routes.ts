import crypto from "node:crypto";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { resolvePublicWebhookDestination } from "../lib/ssrfGuard";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { requireFeature } from "../services/features.service";
import { retryWebhookDelivery, sendTestWebhook } from "../services/webhook.service";
import { webhookHealth } from "../lib/webhookHealth";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("webhooks"));

const webhookPublicFields = {
  id: true,
  tenantId: true,
  url: true,
  events: true,
  isActive: true,
  retryAttempts: true,
  retryDelay: true,
  createdAt: true,
  updatedAt: true,
} as const;

const EVENT_VALUES = [
  "MESSAGE_SENT",
  "MESSAGE_RECEIVED",
  "MESSAGE_STATUS",
  "MESSAGE_ECHO",
  "LEAD_CREATED",
  "CONTACT_TAGGED",
  "CONTACT_OPTED_IN",
  "CONTACT_OPTED_OUT",
  "CAMPAIGN_COMPLETED",
  "CONVERSATION_ASSIGNED",
  "APPOINTMENT_BOOKED",
  "FORM_SUBMITTED",
  "REMINDER_SENT",
  "REMINDER_FAILED",
  "REMINDER_SKIPPED",
  "TOKEN_EXPIRING",
] as const;

const createSchema = z.object({
  url: z.string().url().max(500),
  events: z.array(z.enum(EVENT_VALUES)).min(1).max(EVENT_VALUES.length),
  isActive: z.boolean().default(true),
});

const updateSchema = z.object({
  url: z.string().url().max(500).optional(),
  events: z.array(z.enum(EVENT_VALUES)).min(1).max(EVENT_VALUES.length).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  "/",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const items = await prisma.webhook.findMany({
        where: { tenantId: req.tenantId },
        orderBy: { createdAt: "desc" },
        select: webhookPublicFields,
      });
      res.json({ success: true, data: await withHealth(items) });
    } catch (err) {
      next(err);
    }
  },
);

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Adds delivery health to each webhook: latest attempt plus delivered and
 * failed attempts in the last 24 hours. Ids come from the caller's
 * tenant-scoped list, so the log reads stay inside that tenant.
 */
async function withHealth<T extends { id: string }>(items: T[]) {
  if (items.length === 0) return [];
  const ids = items.map((item) => item.id);
  const recent = { webhookId: { in: ids }, createdAt: { gte: new Date(Date.now() - DAY_MS) } };
  const [latest, delivered, attempted] = await Promise.all([
    Promise.all(ids.map((webhookId) => prisma.webhookLog.findFirst({
      where: { webhookId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, statusCode: true },
    }))),
    prisma.webhookLog.groupBy({ by: ["webhookId"], where: { ...recent, statusCode: { gte: 200, lt: 300 } }, _count: { _all: true } }),
    prisma.webhookLog.groupBy({ by: ["webhookId"], where: recent, _count: { _all: true } }),
  ]);
  const count = (rows: Array<{ webhookId: string; _count: { _all: number } }>, id: string) =>
    rows.find((row) => row.webhookId === id)?._count._all ?? 0;
  return items.map((item, index) => {
    const ok = count(delivered, item.id);
    return { ...item, health: webhookHealth({ latest: latest[index], delivered24h: ok, failed24h: count(attempted, item.id) - ok }) };
  });
}

router.get("/events", (_req, res) => {
  res.json({ success: true, data: EVENT_VALUES });
});

router.post(
  "/",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      await resolvePublicWebhookDestination(body.url);
      const secret = crypto.randomBytes(24).toString("hex");
      const created = await prisma.webhook.create({
        data: {
          tenantId: req.tenantId!,
          url: body.url,
          events: body.events,
          isActive: body.isActive,
          secret,
        },
        select: { ...webhookPublicFields, secret: true },
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Webhook",
        resourceId: created.id,
        newValues: { url: created.url, events: created.events },
        ...extractRequestMeta(req),
      });
      // Return the secret ONCE on create; PATCH/list won't expose it.
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      const existing = await prisma.webhook.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Webhook not found.");
      }
      if (body.url !== undefined) await resolvePublicWebhookDestination(body.url);
      const before = await prisma.webhook.findFirst({ where: { id: existing.id, tenantId: req.tenantId }, select: { url: true, events: true, isActive: true } });
      const updated = await prisma.webhook.update({
        where: { id: existing.id },
        data: body,
        select: webhookPublicFields,
      });
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "Webhook", resourceId: updated.id,
        oldValues: before ?? undefined, newValues: body, ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.webhook.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Webhook not found.");
      }
      await prisma.webhook.delete({ where: { id: existing.id } });
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "Webhook", resourceId: existing.id,
        oldValues: { url: existing.url, events: existing.events, isActive: existing.isActive }, ...extractRequestMeta(req),
      });
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id/logs",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.webhook.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Webhook not found.");
      }
      const logs = await prisma.webhookLog.findMany({
        where: { webhookId: existing.id },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      res.json({ success: true, data: logs });
    } catch (err) {
      next(err);
    }
  },
);

// POST /webhooks/:id/rotate-secret — new signing secret, shown once (ADR-088).
// The old one stops working at once; queued retries are signed with the new one.
router.post(
  "/:id/rotate-secret",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.webhook.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true },
      });
      if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Webhook not found.");
      const secret = crypto.randomBytes(24).toString("hex");
      await prisma.webhook.update({ where: { id: existing.id }, data: { secret } });
      await logAudit({
        tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "Webhook", resourceId: existing.id,
        newValues: { secretRotated: true }, ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { id: existing.id, secret } });
    } catch (err) {
      next(err);
    }
  },
);

// POST /webhooks/:id/logs/:logId/retry — deliver a logged event again now.
router.post(
  "/:id/logs/:logId/retry",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await retryWebhookDelivery(req.tenantId!, req.params.id, req.params.logId);
      if (!result) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Delivery not found.");
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// POST /webhooks/:id/test — send one TEST event now and show the result.
router.post(
  "/:id/test",
  requirePermission(Permissions.WABA_CONFIGURE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await sendTestWebhook(req.tenantId!, req.params.id);
      if (!result) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Webhook not found.");
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
