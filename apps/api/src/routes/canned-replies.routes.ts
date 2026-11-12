import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { conversationAssignmentScope } from "../services/conversationAccess";
import { legacyFields, parseQuickReplyCsv, sendQuickReply, stepsSchema, toCsv } from "../services/quickReply.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const shortcutSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^\/[a-z0-9_-]+$/, "Shortcut must start with / and use lowercase letters, digits, _ or -");

const additionalMessagesSchema = z.array(
  z.string().max(1024).refine((message) => message.trim().length > 0, "Message must contain text."),
).max(4).optional();

// v2: steps (rich messages in order), mode and number scope. The older
// body/additionalMessages form still works; with steps, they are mirrored.
const v2Fields = {
  steps: stepsSchema.optional(),
  mode: z.enum(["EDIT", "SEND"]).optional(),
  wabaNumberIds: z.array(z.string().min(1).max(40)).max(50).optional(),
};
const createSchema = z.object({
  shortcut: shortcutSchema,
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(1024).optional(),
  additionalMessages: additionalMessagesSchema,
  ...v2Fields,
}).refine((b) => Boolean(b.body || b.steps), "Add a message.");

const updateSchema = z.object({
  shortcut: shortcutSchema.optional(),
  title: z.string().min(1).max(80).optional(),
  body: z.string().min(1).max(1024).optional(),
  additionalMessages: additionalMessagesSchema,
  ...v2Fields,
});

async function assertNumbers(tenantId: string, ids: string[] | undefined) {
  if (!ids?.length) return;
  const found = await prisma.wabaNumber.count({ where: { tenantId, id: { in: ids } } });
  if (found !== new Set(ids).size) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Pick numbers from this account.");
}

function withLegacy<T extends { steps?: unknown; title?: string; body?: string }>(body: T, title: string) {
  if (!body.steps) return body;
  const steps = stepsSchema.parse(body.steps);
  return { ...body, steps, ...legacyFields(steps, title) };
}

function writeError(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return new ApiError(ErrorCodes.CONFLICT, 409, "A canned reply with this shortcut already exists.");
    }
    if (error.code === "P2025") {
      return new ApiError(ErrorCodes.NOT_FOUND, 404, "Canned reply not found.");
    }
  }
  return error;
}

function auditChange(req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", id: string) {
  return logAudit({
    tenantId: req.tenantId!,
    userId: req.userId!,
    action,
    resource: "CannedReply",
    resourceId: id,
    ...extractRequestMeta(req),
  });
}

router.get(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    try {
      // ?wabaNumberId=… → replies for every number plus those limited to it.
      const numberId = typeof req.query.wabaNumberId === "string" ? req.query.wabaNumberId : undefined;
      const items = await prisma.cannedReply.findMany({
        where: {
          tenantId: req.tenantId,
          ...(numberId ? { OR: [{ wabaNumberIds: { isEmpty: true } }, { wabaNumberIds: { has: numberId } }] } : {}),
        },
        orderBy: { shortcut: "asc" },
      });
      _res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      await assertNumbers(req.tenantId!, body.wabaNumberIds);
      const data = withLegacy(body, body.title);
      const created = await prisma.cannedReply.create({
        data: { tenantId: req.tenantId!, ...data, body: data.body ?? body.title },
      });
      await auditChange(req, "CREATE", created.id);
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(writeError(err));
    }
  },
);

router.patch(
  "/:id",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      await assertNumbers(req.tenantId!, body.wabaNumberIds);
      // Mirroring steps into the older text fields needs the name as a
      // fallback; only read it when steps change without a new name.
      let title = body.title;
      if (body.steps && !title) {
        const current = await prisma.cannedReply.findFirst({ where: { id: req.params.id, tenantId: req.tenantId! }, select: { title: true } });
        if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Canned reply not found.");
        title = current.title;
      }
      const updated = await prisma.cannedReply.update({
        where: { id: req.params.id, tenantId: req.tenantId! },
        data: withLegacy(body, title ?? ""),
      });
      if (Object.keys(body).length > 0) await auditChange(req, "UPDATE", updated.id);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(writeError(err));
    }
  },
);

// POST /canned-replies/:id/send { conversationId } — send every message of
// the reply, in order, through the normal checked send path.
router.post(
  "/:id/send",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { conversationId } = z.object({ conversationId: z.string().min(1).max(40) }).strict().parse(req.body);
      const me = await prisma.user.findFirst({ where: { id: req.userId!, tenantId: req.tenantId! }, select: { name: true } });
      const result = await sendQuickReply({
        tenantId: req.tenantId!, replyId: req.params.id, conversationId, actorUserId: req.userId!, actorName: me?.name,
        scope: conversationAssignmentScope(req.userRole, req.userId, req.customRole?.chatScope),
      });
      // A step can fail after earlier ones went out; report how far it got.
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// GET /canned-replies/export.csv — one row per message.
router.get(
  "/export.csv",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const [replies, numbers] = await Promise.all([
        prisma.cannedReply.findMany({ where: { tenantId: req.tenantId }, orderBy: { shortcut: "asc" } }),
        prisma.wabaNumber.findMany({ where: { tenantId: req.tenantId }, select: { id: true, displayPhoneNumber: true } }),
      ]);
      const csv = toCsv(replies, new Map(numbers.map((n) => [n.id, (n.displayPhoneNumber ?? n.id).replace(/[^0-9+]/g, "")])));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", "attachment; filename=quick-replies.csv");
      res.send(csv);
    } catch (err) {
      next(err);
    }
  },
);

// POST /canned-replies/import { csv, replaceExisting, dryRun } — checks every
// line first; nothing is saved while there are problems.
router.post(
  "/import",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { csv, replaceExisting, dryRun } = z.object({
        csv: z.string().min(1).max(2_000_000), replaceExisting: z.boolean().default(false), dryRun: z.boolean().default(false),
      }).strict().parse(req.body);
      const tenantId = req.tenantId!;
      const { replies, errors } = parseQuickReplyCsv(csv);
      const numbers = await prisma.wabaNumber.findMany({ where: { tenantId }, select: { id: true, displayPhoneNumber: true } });
      const byPhone = new Map(numbers.map((n) => [(n.displayPhoneNumber ?? "").replace(/[^0-9]/g, ""), n.id]));
      const existing = new Set((await prisma.cannedReply.findMany({ where: { tenantId, shortcut: { in: replies.map((r) => r.shortcut) } }, select: { shortcut: true } })).map((r) => r.shortcut));
      const plan = replies.map((r) => {
        const ids = r.numbers === "all" ? [] : r.numbers.map((p) => byPhone.get(p.replace(/[^0-9]/g, "")));
        if (ids.some((x) => !x)) errors.push({ line: 0, message: `${r.shortcut}: a number in “numbers” isn't on this account.` });
        const action = existing.has(r.shortcut) ? (replaceExisting ? "replace" : "skip") : "create";
        return { ...r, wabaNumberIds: ids.filter(Boolean) as string[], action };
      });
      if (dryRun || errors.length) {
        // Always 200 with the line-by-line result; nothing was saved.
        res.json({ success: true, data: { saved: false, errors, plan: plan.map(({ shortcut, action, steps }) => ({ shortcut, action, messages: steps.length })) } });
        return;
      }
      await prisma.$transaction(async (tx) => {
        for (const r of plan) {
          if (r.action === "skip") continue;
          const data = { title: r.title, mode: r.mode, wabaNumberIds: r.wabaNumberIds, steps: r.steps, ...legacyFields(r.steps, r.title) };
          await tx.cannedReply.upsert({
            where: { tenantId_shortcut: { tenantId, shortcut: r.shortcut } },
            create: { tenantId, shortcut: r.shortcut, ...data },
            update: data,
          });
        }
      });
      await logAudit({ tenantId, userId: req.userId!, action: "CREATE", resource: "CannedReply", newValues: { imported: plan.filter((p) => p.action !== "skip").length }, ...extractRequestMeta(req) });
      res.json({ success: true, data: { saved: true, errors: [], plan: plan.map(({ shortcut, action, steps }) => ({ shortcut, action, messages: steps.length })) } });
    } catch (err) {
      next(writeError(err));
    }
  },
);

router.delete(
  "/:id",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const deleted = await prisma.cannedReply.delete({
        where: { id: req.params.id, tenantId: req.tenantId! },
      });
      await auditChange(req, "DELETE", deleted.id);
      res.json({ success: true });
    } catch (err) {
      next(writeError(err));
    }
  },
);

export default router;
