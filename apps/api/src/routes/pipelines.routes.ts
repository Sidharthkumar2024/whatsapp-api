// ============================================================================
// Sales pipeline v2.
//   /api/v1/pipelines   pipelines, stages, deal fields, board, list, reports
//   /api/v1/deals       create, read (with timeline), edit, move, notes, delete
// Reads need CONTACT_READ, deal edits LEAD_UPDATE, pipeline settings
// TEAM_MANAGE. Agents only see and change deals assigned to them.
// ============================================================================

import { dispatchFlowTriggers } from "../services/flow/flowTrigger.service";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { conversationAssignmentScope } from "../services/conversationAccess";
import { dealScope, requireCrmAccess } from "../services/crmAccess.service";
import { requireFeature } from "../services/features.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import {
  createPipeline, deletePipeline, ensureDefaultPipeline, listPipelines, moveDeal, pipelineReport, saveStages,
  stageDurationsFrom, updatePipeline,
} from "../services/pipeline.service";

const read = requirePermission(Permissions.CONTACT_READ);
const write = requirePermission(Permissions.LEAD_UPDATE);
const settings = requirePermission(Permissions.TEAM_MANAGE);

/** Which deals the caller sees (ADR-173). */
const ownScope = dealScope;

async function assertAssignee(tenantId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const ok = await prisma.user.findFirst({ where: { id: assigneeId, tenantId, status: "ACTIVE" }, select: { id: true } });
  if (!ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Owner must be an active member of this account.");
}

// ---------------------------------------------------------------- pipelines
export const pipelinesRouter = Router();
pipelinesRouter.use(requireAuth, requireTenantScope, requireFeature("crm"), requireCrmAccess);

pipelinesRouter.get("/", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listPipelines(req.tenantId!) });
  } catch (err) { next(err); }
});

pipelinesRouter.post("/", settings, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).strict().parse(req.body);
    const p = await createPipeline(req.tenantId!, name);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "Pipeline", resourceId: p.id, newValues: { name }, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data: p });
  } catch (err) { next(err); }
});

// Deal fields (declared before /:id routes).
const dealFieldSchema = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{0,39}$/, "Use lowercase letters, numbers and _ for the key."),
  label: z.string().trim().min(1).max(60),
  type: z.enum(["TEXT", "NUMBER", "DATE", "DROPDOWN"]),
  options: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
});

pipelinesRouter.get("/deal-fields", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await prisma.dealField.findMany({ where: { tenantId: req.tenantId! }, orderBy: { sortOrder: "asc" } }) });
  } catch (err) { next(err); }
});

pipelinesRouter.put("/deal-fields", settings, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { fields } = z.object({ fields: z.array(dealFieldSchema).max(30) }).strict().parse(req.body);
    const keys = fields.map((f) => f.key);
    if (new Set(keys).size !== keys.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Each field needs its own key.");
    if (fields.some((f) => f.type === "DROPDOWN" && f.options.length === 0)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Dropdown fields need options.");
    const tenantId = req.tenantId!;
    const saved = await prisma.$transaction(async (tx) => {
      await tx.dealField.deleteMany({ where: { tenantId, key: { notIn: keys } } });
      for (const [i, f] of fields.entries()) {
        await tx.dealField.upsert({
          where: { tenantId_key: { tenantId, key: f.key } },
          create: { tenantId, ...f, sortOrder: i },
          update: { label: f.label, type: f.type, options: f.options, sortOrder: i },
        });
      }
      return tx.dealField.findMany({ where: { tenantId }, orderBy: { sortOrder: "asc" } });
    });
    await logAudit({ tenantId, userId: req.userId!, action: "UPDATE", resource: "DealField", newValues: { keys }, ...extractRequestMeta(req) });
    res.json({ success: true, data: saved });
  } catch (err) { next(err); }
});

pipelinesRouter.patch("/:id", settings, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({ name: z.string().trim().min(1).max(60).optional(), isDefault: z.literal(true).optional() }).strict().parse(req.body);
    const p = await updatePipeline(req.tenantId!, req.params.id, body);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "Pipeline", resourceId: p.id, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: p });
  } catch (err) { next(err); }
});

pipelinesRouter.delete("/:id", settings, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deletePipeline(req.tenantId!, req.params.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "Pipeline", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

pipelinesRouter.put("/:id/stages", settings, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { stages } = z.object({
      stages: z.array(z.object({
        id: z.string().min(1).max(40).optional(),
        name: z.string().trim().min(1).max(40),
        color: z.string().trim().max(9),
        winPercent: z.number().int(),
        kind: z.enum(["OPEN", "WON", "LOST"]),
      })).max(20),
    }).strict().parse(req.body);
    const saved = await saveStages(req.tenantId!, req.params.id, stages);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "PipelineStage", resourceId: req.params.id, newValues: { stages: saved.map((s) => s.name) }, ...extractRequestMeta(req) });
    res.json({ success: true, data: saved });
  } catch (err) { next(err); }
});

const boardQuery = z.object({
  search: z.string().trim().max(80).optional(),
  ownerId: z.string().max(40).optional(),
  status: z.enum(["open", "won", "lost"]).optional(),
  tag: z.string().trim().max(40).optional(),
});

function dealFilter(req: RequestWithAuth, pipelineId: string, q: z.infer<typeof boardQuery>): Prisma.LeadWhereInput {
  return {
    tenantId: req.tenantId!, pipelineId,
    AND: [...(ownScope(req).AND ?? []), ...(q.ownerId ? [{ assigneeId: q.ownerId === "none" ? null : q.ownerId }] : [])],
    ...(q.status ? { stage: { kind: q.status === "open" ? "OPEN" : q.status === "won" ? "WON" : "LOST" } } : {}),
    ...(q.tag ? { dealTags: { has: q.tag } } : {}),
    ...(q.search ? { OR: [
      { title: { contains: q.search, mode: "insensitive" } },
      { contact: { name: { contains: q.search, mode: "insensitive" } } },
      { contact: { phoneNumber: { contains: q.search } } },
    ] } : {}),
  };
}

const dealCardSelect = {
  id: true, title: true, value: true, stageId: true, status: true, assigneeId: true, expectedCloseAt: true, dealTags: true,
  lostReason: true, createdAt: true, stageEnteredAt: true,
  contact: { select: { id: true, name: true, phoneNumber: true } },
  assignee: { select: { id: true, name: true } },
  company: { select: { id: true, name: true } },
} as const;

pipelinesRouter.get("/:id/board", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await ensureDefaultPipeline(req.tenantId!);
    const q = boardQuery.parse(req.query);
    const pipeline = await prisma.pipeline.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId! }, include: { stages: { orderBy: { sortOrder: "asc" } } },
    });
    if (!pipeline) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Pipeline not found.");
    const deals = await prisma.lead.findMany({ where: dealFilter(req, pipeline.id, q), orderBy: { updatedAt: "desc" }, take: 1000, select: dealCardSelect });
    res.json({
      success: true,
      data: {
        pipeline: { id: pipeline.id, name: pipeline.name, isDefault: pipeline.isDefault },
        stages: pipeline.stages.map((s) => {
          const inStage = deals.filter((d) => d.stageId === s.id);
          return { ...s, count: inStage.length, totalValue: inStage.reduce((a, d) => a + (d.value ?? 0), 0), deals: inStage };
        }),
        truncated: deals.length === 1000,
      },
    });
  } catch (err) { next(err); }
});

pipelinesRouter.get("/:id/reports", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { days } = z.object({ days: z.coerce.number().int().refine((d) => [30, 90, 365].includes(d)).default(90) }).parse(req.query);
    const since = new Date(Date.now() - days * 86_400_000);
    const pipeline = await prisma.pipeline.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId! }, include: { stages: { orderBy: { sortOrder: "asc" } } },
    });
    if (!pipeline) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Pipeline not found.");
    // Open deals regardless of age; closed ones inside the period.
    const deals = await prisma.lead.findMany({
      where: { tenantId: req.tenantId!, pipelineId: pipeline.id, ...ownScope(req), OR: [{ closedAt: null }, { closedAt: { gte: since } }] },
      select: { id: true, value: true, stageId: true, status: true, assigneeId: true, createdAt: true, closedWonAt: true, closedAt: true, lostReason: true },
      take: 5000,
    });
    const activities = await prisma.leadActivity.findMany({
      where: { tenantId: req.tenantId!, leadId: { in: deals.map((d) => d.id) }, toStageId: { not: null } },
      select: { leadId: true, toStageId: true, createdAt: true },
      take: 20000,
    });
    const report = pipelineReport(pipeline.stages, deals, stageDurationsFrom(activities));
    const agents = await prisma.user.findMany({
      where: { tenantId: req.tenantId!, id: { in: report.perAgent.map((a) => a.assigneeId).filter((id) => id !== "unassigned") } },
      select: { id: true, name: true },
    });
    res.json({ success: true, data: { days, ...report, agents } });
  } catch (err) { next(err); }
});

// -------------------------------------------------------------------- deals
export const dealsRouter = Router();
dealsRouter.use(requireAuth, requireTenantScope, requireFeature("crm"), requireCrmAccess);

const dealBody = {
  title: z.string().trim().min(1).max(200),
  value: z.number().nonnegative().max(1e12).nullable(),
  contactId: z.string().min(1).max(40),
  assigneeId: z.string().min(1).max(40).nullable(),
  expectedCloseAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date.").nullable(),
  dealTags: z.array(z.string().trim().min(1).max(40)).max(20),
  description: z.string().max(2000).nullable(),
  dealFields: z.record(z.string(), z.union([z.string().max(500), z.number(), z.null()])),
  companyId: z.string().min(1).max(40).nullable(),
};

async function assertCompany(tenantId: string, companyId: string | null | undefined) {
  if (!companyId) return;
  const ok = await prisma.company.findFirst({ where: { id: companyId, tenantId }, select: { id: true } });
  if (!ok) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Company not found.");
}

async function validFields(tenantId: string, values: Record<string, unknown> | undefined) {
  if (!values) return undefined;
  const defs = await prisma.dealField.findMany({ where: { tenantId } });
  const out: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(values)) {
    const def = defs.find((d) => d.key === k);
    if (!def) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Unknown deal field “${k}”.`);
    if (v === null || v === "") { out[k] = null; continue; }
    if (def.type === "NUMBER" && Number.isNaN(Number(v))) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${def.label} must be a number.`);
    if (def.type === "DATE" && Number.isNaN(Date.parse(String(v)))) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${def.label} must be a date.`);
    if (def.type === "DROPDOWN" && !def.options.includes(String(v))) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Pick one of the options for ${def.label}.`);
    out[k] = def.type === "NUMBER" ? Number(v) : String(v);
  }
  return out;
}

dealsRouter.post("/", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      ...dealBody,
      value: dealBody.value.optional(), assigneeId: dealBody.assigneeId.optional(), expectedCloseAt: dealBody.expectedCloseAt.optional(),
      dealTags: dealBody.dealTags.default([]), description: dealBody.description.optional(), dealFields: dealBody.dealFields.optional(),
      companyId: dealBody.companyId.optional(),
      stageId: z.string().min(1).max(128).optional(),
    }).strict().parse(req.body);
    const tenantId = req.tenantId!;
    const contact = await prisma.contact.findFirst({ where: { id: body.contactId, tenantId }, select: { id: true, companyId: true } });
    if (!contact) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
    await assertCompany(tenantId, body.companyId);
    // Agents own what they create.
    const assigneeId = req.userRole === "AGENT" ? req.userId! : body.assigneeId ?? req.userId!;
    await assertAssignee(tenantId, assigneeId);
    const defaultPipelineId = await ensureDefaultPipeline(tenantId);
    const stage = body.stageId
      ? await prisma.pipelineStage.findFirst({ where: { id: body.stageId, tenantId } })
      : await prisma.pipelineStage.findFirst({ where: { tenantId, pipelineId: defaultPipelineId, kind: "OPEN" }, orderBy: { sortOrder: "asc" } });
    if (!stage) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Stage not found.");
    if (stage.kind === "LOST") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Create the deal in an open stage, then mark it lost.");
    const fields = await validFields(tenantId, body.dealFields);
    const now = new Date();
    const deal = await prisma.$transaction(async (tx) => {
      const d = await tx.lead.create({
        data: {
          tenantId, contactId: contact.id, title: body.title, value: body.value ?? null, description: body.description ?? null,
          companyId: body.companyId === undefined ? contact.companyId : body.companyId,
          assigneeId, pipelineId: stage.pipelineId, stageId: stage.id, stageEnteredAt: now, status: stage.status,
          probability: stage.winPercent / 100, expectedCloseAt: body.expectedCloseAt ? new Date(body.expectedCloseAt) : null,
          dealTags: body.dealTags, dealFields: fields as Prisma.InputJsonValue | undefined,
          ...(stage.kind === "WON" ? { closedAt: now, closedWonAt: now } : {}),
        },
      });
      await tx.leadActivity.create({ data: { tenantId, leadId: d.id, kind: "created", toStageId: stage.id, actorType: "user", actorUserId: req.userId } });
      return d;
    });
    await logAudit({ tenantId, userId: req.userId!, action: "CREATE", resource: "Lead", resourceId: deal.id, newValues: { title: deal.title, stageId: stage.id }, ...extractRequestMeta(req) });
    void dispatchFlowTriggers({
      tenantId, trigger: "lead_created", contactId: deal.contactId, initialVars: { leadId: deal.id, leadTitle: deal.title },
    });
    res.status(201).json({ success: true, data: deal });
  } catch (err) { next(err); }
});

dealsRouter.get("/:id", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const deal = await prisma.lead.findFirst({
      where: { id: req.params.id, tenantId: req.tenantId!, ...ownScope(req) },
      include: {
        contact: { select: { id: true, name: true, phoneNumber: true } },
        assignee: { select: { id: true, name: true } },
        company: { select: { id: true, name: true } },
        stage: true,
        activities: { orderBy: { createdAt: "desc" }, take: 100 },
      },
    });
    if (!deal) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    const stageIds = [...new Set(deal.activities.flatMap((a) => [a.fromStageId, a.toStageId]).filter(Boolean) as string[])];
    const userIds = [...new Set(deal.activities.map((a) => a.actorUserId).filter(Boolean) as string[])];
    const [stages, users] = await Promise.all([
      prisma.pipelineStage.findMany({ where: { tenantId: req.tenantId!, id: { in: stageIds } }, select: { id: true, name: true } }),
      prisma.user.findMany({ where: { tenantId: req.tenantId!, id: { in: userIds } }, select: { id: true, name: true } }),
    ]);
    res.json({ success: true, data: { ...deal, stageNames: Object.fromEntries(stages.map((s) => [s.id, s.name])), userNames: Object.fromEntries(users.map((u) => [u.id, u.name])) } });
  } catch (err) { next(err); }
});

/**
 * What surrounds a deal: the contact's latest chat, calls, follow-ups and other
 * deals. The chat and calls follow the Inbox access rules of the caller.
 */
dealsRouter.get("/:id/context", read, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.tenantId!;
    const deal = await prisma.lead.findFirst({ where: { id: req.params.id, tenantId, ...ownScope(req) }, select: { id: true, contactId: true } });
    if (!deal) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    const mayReadChats = !req.customRole || req.customRole.permissions.includes(Permissions.CONVERSATION_READ);
    const [conversation, tasks, otherDeals] = await Promise.all([
      mayReadChats
        ? prisma.conversation.findFirst({
          where: { tenantId, contactId: deal.contactId, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole) },
          orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } },
          select: {
            id: true, channel: true, lastInboundAt: true,
            messages: {
              where: { hiddenInInbox: false }, orderBy: { createdAt: "desc" }, take: 20,
              select: { id: true, direction: true, status: true, content: true, mediaType: true, createdAt: true },
            },
          },
        })
        : null,
      prisma.followUpTask.findMany({
        where: { tenantId, leadId: deal.id, status: { not: "CANCELLED" }, ...(req.userRole === "AGENT" ? { assigneeId: req.userId ?? "" } : {}) },
        orderBy: [{ status: "asc" }, { dueAt: "asc" }], take: 50,
        select: { id: true, title: true, status: true, dueAt: true, assignee: { select: { id: true, name: true } } },
      }),
      prisma.lead.findMany({
        where: { tenantId, contactId: deal.contactId, id: { not: deal.id }, ...ownScope(req) },
        orderBy: { updatedAt: "desc" }, take: 10,
        select: { id: true, title: true, value: true, stage: { select: { name: true, color: true } } },
      }),
    ]);
    const calls = conversation || (mayReadChats && req.userRole !== "AGENT" && !req.customRole)
      ? await prisma.callLog.findMany({
        where: { tenantId, contactId: deal.contactId }, orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, direction: true, status: true, durationSeconds: true, aiSummary: true, startedAt: true, createdAt: true },
      })
      : [];
    res.json({ success: true, data: {
      conversation: conversation && { ...conversation, messages: [...conversation.messages].reverse() },
      calls, tasks, otherDeals,
    } });
  } catch (err) { next(err); }
});

dealsRouter.patch("/:id", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      title: dealBody.title.optional(), value: dealBody.value.optional(), assigneeId: dealBody.assigneeId.optional(),
      expectedCloseAt: dealBody.expectedCloseAt.optional(), dealTags: dealBody.dealTags.optional(),
      description: dealBody.description.optional(), dealFields: dealBody.dealFields.optional(),
      companyId: dealBody.companyId.optional(),
    }).strict().parse(req.body);
    const tenantId = req.tenantId!;
    const existing = await prisma.lead.findFirst({ where: { id: req.params.id, tenantId, ...ownScope(req) } });
    if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    if (req.userRole === "AGENT" && body.assigneeId !== undefined) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Agents can't change a deal's owner.");
    if (body.assigneeId) await assertAssignee(tenantId, body.assigneeId);
    await assertCompany(tenantId, body.companyId);
    const fields = await validFields(tenantId, body.dealFields);
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.lead.update({
        where: { id: existing.id },
        data: {
          title: body.title, value: body.value, description: body.description, dealTags: body.dealTags,
          assigneeId: body.assigneeId, companyId: body.companyId,
          expectedCloseAt: body.expectedCloseAt === undefined ? undefined : body.expectedCloseAt ? new Date(body.expectedCloseAt) : null,
          dealFields: fields ? ({ ...((existing.dealFields as object) ?? {}), ...fields } as Prisma.InputJsonValue) : undefined,
        },
      });
      const changes = Object.keys(body);
      if (body.assigneeId !== undefined && body.assigneeId !== existing.assigneeId) {
        await tx.leadActivity.create({ data: { tenantId, leadId: u.id, kind: "owner", note: body.assigneeId ?? "unassigned", actorType: "user", actorUserId: req.userId } });
      }
      if (changes.some((c) => c !== "assigneeId")) {
        await tx.leadActivity.create({ data: { tenantId, leadId: u.id, kind: "updated", note: changes.filter((c) => c !== "assigneeId").join(", "), actorType: "user", actorUserId: req.userId } });
      }
      return u;
    });
    await logAudit({ tenantId, userId: req.userId!, action: "UPDATE", resource: "Lead", resourceId: updated.id, newValues: body, ...extractRequestMeta(req) });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
});

dealsRouter.post("/:id/move", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { stageId, lostReason } = z.object({
      stageId: z.string().min(1).max(128), lostReason: z.string().trim().max(200).nullable().optional(),
    }).strict().parse(req.body);
    if (!(await prisma.lead.findFirst({ where: { id: req.params.id, tenantId: req.tenantId!, ...ownScope(req) }, select: { id: true } }))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    }
    const deal = await moveDeal(req.tenantId!, req.params.id, stageId, { type: "user", userId: req.userId }, {
      lostReason, onlyAssigneeId: req.userRole === "AGENT" ? req.userId : undefined,
    });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "Lead", resourceId: deal.id, newValues: { stageId, status: deal.status, lostReason }, ...extractRequestMeta(req) });
    res.json({ success: true, data: deal });
  } catch (err) { next(err); }
});

dealsRouter.post("/:id/notes", write, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { note } = z.object({ note: z.string().trim().min(1).max(2000) }).strict().parse(req.body);
    const deal = await prisma.lead.findFirst({ where: { id: req.params.id, tenantId: req.tenantId!, ...ownScope(req) }, select: { id: true } });
    if (!deal) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    const a = await prisma.leadActivity.create({ data: { tenantId: req.tenantId!, leadId: deal.id, kind: "note", note, actorType: "user", actorUserId: req.userId } });
    res.status(201).json({ success: true, data: a });
  } catch (err) { next(err); }
});

dealsRouter.delete("/:id", settings, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const deal = await prisma.lead.findFirst({ where: { id: req.params.id, tenantId: req.tenantId! }, select: { id: true, title: true } });
    if (!deal) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    await prisma.lead.delete({ where: { id: deal.id } });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "Lead", resourceId: deal.id, oldValues: { title: deal.title }, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});
