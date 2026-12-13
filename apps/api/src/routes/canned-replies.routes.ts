import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requireExportAllowed, requirePermission, requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { conversationAssignmentScope } from "../services/conversationAccess";
import { legacyFields, parseQuickReplyCsv, recordQuickReplyUse, sendQuickReply, stepsSchema, toCsv } from "../services/quickReply.service";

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

async function assertNumbers(tenantId: string, ids: string[] | undefined, allowed: string[] = []) {
  if (allowed.length && (!ids?.length || ids.some((id) => !allowed.includes(id)))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Pick only WhatsApp numbers available to your role.");
  }
  if (!ids?.length) return;
  const found = await prisma.wabaNumber.count({ where: { tenantId, id: { in: ids } } });
  if (found !== new Set(ids).size) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Pick numbers from this account.");
}

function replyNumberFilter(ids: string[]): Prisma.CannedReplyWhereInput {
  if (!ids.length) return {};
  return { OR: [{ wabaNumberIds: { isEmpty: true } }, { wabaNumberIds: { hasSome: ids } }] };
}

function visibleReplyNumbers<T extends { wabaNumberIds: string[] }>(reply: T, allowed: string[]): T {
  if (!allowed.length) return reply;
  return { ...reply, wabaNumberIds: reply.wabaNumberIds.filter((id) => allowed.includes(id)) };
}

function canManageReplyNumbers(ids: string[], allowed: string[]) {
  return !allowed.length || (ids.length > 0 && ids.every((id) => allowed.includes(id)));
}

async function replyWriteScope(req: RequestWithAuth, id: string): Promise<Prisma.CannedReplyWhereUniqueInput> {
  const where = { id, tenantId: req.tenantId! };
  const allowed = req.customRole?.numberIds ?? [];
  if (!allowed.length) return where;
  const current = await prisma.cannedReply.findFirst({ where, select: { wabaNumberIds: true } });
  if (!current || !canManageReplyNumbers(current.wabaNumberIds, allowed)) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Canned reply not found.");
  }
  return { ...where, wabaNumberIds: { equals: current.wabaNumberIds } };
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
  "/number-options",
  requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD),
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const allowed = req.customRole?.numberIds ?? [];
      const numbers = await prisma.wabaNumber.findMany({
        where: { tenantId: req.tenantId!, ...(allowed.length ? { id: { in: allowed } } : {}) },
        select: { id: true, label: true, displayPhoneNumber: true },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });
      res.set("Cache-Control", "no-store").json({ success: true, data: { numbers, canUseAll: !allowed.length } });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/",
  requirePermission(Permissions.CONVERSATION_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { wabaNumberId, conversationId } = z.object({
        wabaNumberId: z.string().min(1).max(40).optional(),
        conversationId: z.string().min(1).max(40).optional(),
      }).parse(req.query);
      const allowed = req.customRole?.numberIds ?? [];
      let numberId = wabaNumberId;
      if (conversationId) {
        const conversation = await prisma.conversation.findFirst({
          where: { id: conversationId, tenantId: req.tenantId!, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) },
          select: { channel: true, wabaNumberId: true },
        });
        if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
        numberId = conversation.channel === "WHATSAPP" ? conversation.wabaNumberId ?? (
          await prisma.wabaNumber.findFirst({ where: { tenantId: req.tenantId!, isPrimary: true }, select: { id: true } })
        )?.id : undefined;
      }
      if (numberId && allowed.length && !allowed.includes(numberId)) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
      }
      const items = await prisma.cannedReply.findMany({
        where: {
          tenantId: req.tenantId,
          ...(conversationId && !numberId ? { wabaNumberIds: { isEmpty: true } } : replyNumberFilter(numberId ? [numberId] : allowed)),
        },
        orderBy: { shortcut: "asc" },
      });
      res.json({ success: true, data: items.map((reply) => visibleReplyNumbers(reply, allowed)) });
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
      await assertNumbers(req.tenantId!, body.wabaNumberIds, req.customRole?.numberIds);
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
      if (body.wabaNumberIds !== undefined) await assertNumbers(req.tenantId!, body.wabaNumberIds, req.customRole?.numberIds);
      const where = await replyWriteScope(req, req.params.id);
      // Mirroring steps into the older text fields needs the name as a
      // fallback; only read it when steps change without a new name.
      let title = body.title;
      if (body.steps && !title) {
        const current = await prisma.cannedReply.findFirst({ where, select: { title: true } });
        if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Canned reply not found.");
        title = current.title;
      }
      const updated = await prisma.cannedReply.update({
        where,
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
        scope: conversationAssignmentScope(req.userRole, req.userId, req.customRole),
      });
      // A step can fail after earlier ones went out; report how far it got.
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// POST /canned-replies/:id/used — the inbox put this reply in the composer
// to edit. Sends through /:id/send are counted there, after they go out.
router.post(
  "/:id/used",
  requirePermission(Permissions.CONVERSATION_REPLY),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const id = z.string().min(1).max(40).parse(req.params.id);
      if (!(await recordQuickReplyUse(req.tenantId!, id))) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Quick reply not found.");
      }
      res.json({ success: true, data: { counted: true } });
    } catch (err) {
      next(err);
    }
  },
);

// GET /canned-replies/export.csv — one row per message.
router.get(
  "/export.csv",
  requirePermission(Permissions.CONVERSATION_READ),
  requireExportAllowed,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const allowed = req.customRole?.numberIds ?? [];
      const [replies, numbers] = await Promise.all([
        prisma.cannedReply.findMany({ where: { tenantId: req.tenantId, ...replyNumberFilter(allowed) }, orderBy: { shortcut: "asc" } }),
        prisma.wabaNumber.findMany({ where: { tenantId: req.tenantId, ...(allowed.length ? { id: { in: allowed } } : {}) }, select: { id: true, displayPhoneNumber: true } }),
      ]);
      const csv = toCsv(replies.map((reply) => visibleReplyNumbers(reply, allowed)), new Map(numbers.map((n) => [n.id, (n.displayPhoneNumber ?? n.id).replace(/[^0-9+]/g, "")])));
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
      const allowed = req.customRole?.numberIds ?? [];
      const { replies, errors } = parseQuickReplyCsv(csv);
      const numbers = await prisma.wabaNumber.findMany({ where: { tenantId, ...(allowed.length ? { id: { in: allowed } } : {}) }, select: { id: true, displayPhoneNumber: true } });
      const byPhone = new Map(numbers.map((n) => [(n.displayPhoneNumber ?? "").replace(/[^0-9]/g, ""), n.id]));
      const existing = new Map((await prisma.cannedReply.findMany({ where: { tenantId, shortcut: { in: replies.map((r) => r.shortcut) } }, select: { id: true, shortcut: true, wabaNumberIds: true } })).map((r) => [r.shortcut, r]));
      const plan = replies.map((r) => {
        const ids = r.numbers === "all" ? [] : r.numbers.map((p) => byPhone.get(p.replace(/[^0-9]/g, "")));
        if ((allowed.length && r.numbers === "all") || ids.some((id) => !id)) {
          errors.push({ line: 0, message: `${r.shortcut}: choose WhatsApp numbers available to your role.` });
        }
        const current = existing.get(r.shortcut);
        if (current && !canManageReplyNumbers(current.wabaNumberIds, allowed)) {
          errors.push({ line: 0, message: `${r.shortcut}: this shortcut isn't available to edit.` });
        }
        const action = current ? (replaceExisting ? "replace" : "skip") : "create";
        return { ...r, wabaNumberIds: ids.filter((id): id is string => !!id), action, current };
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
          if (r.current) {
            await tx.cannedReply.update({
              where: { id: r.current.id, tenantId, ...(allowed.length ? { wabaNumberIds: { equals: r.current.wabaNumberIds } } : {}) },
              data,
            });
          } else {
            await tx.cannedReply.create({ data: { tenantId, shortcut: r.shortcut, ...data } });
          }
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
      const deleted = await prisma.cannedReply.delete({ where: await replyWriteScope(req, req.params.id) });
      await auditChange(req, "DELETE", deleted.id);
      res.json({ success: true });
    } catch (err) {
      next(writeError(err));
    }
  },
);

export default router;
