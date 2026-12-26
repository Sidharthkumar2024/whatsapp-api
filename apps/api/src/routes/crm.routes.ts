// ============================================================================
// CRM home and set-up   /api/v1/crm
//   GET  /overview           deals, quotations and work that need attention
//   /work-types              kinds of team work and who handles them
//   /views                   saved pipeline filters
// Work types are readable by everyone who can raise a task, even without the
// CRM; changing them needs WORKFORCE_MANAGE.
// ============================================================================
import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { crmScope, dealScope, quotationScope, requireCrmAccess } from "../services/crmAccess.service";
import { requireFeature } from "../services/features.service";
import { ensureWorkTypes } from "../services/workType.service";

const router = Router();
router.use(requireAuth, requireTenantScope);
const crm = [requireFeature("crm"), requireCrmAccess, requirePermission(Permissions.CONTACT_READ)];
const manageWork = requirePermission(Permissions.WORKFORCE_MANAGE);
const DAY = 86_400_000;

router.get("/overview", ...crm, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.tenantId!;
    const scope = crmScope(req);
    const now = new Date();
    // The month in India, where the businesses are.
    const india = new Date(now.getTime() + 5.5 * 3_600_000);
    const monthStart = new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), 1) - 5.5 * 3_600_000);
    const deals: Prisma.LeadWhereInput = { tenantId, ...dealScope(req) };
    const mine = scope === "all" ? {} : { assigneeId: req.userId! };
    const card = { id: true, title: true, value: true, updatedAt: true, expectedCloseAt: true, contact: { select: { name: true } }, assignee: { select: { name: true } }, stage: { select: { name: true, color: true } } } as const;
    const [open, won, lost, stageRows, ownerRows, waiting, late, quotes, overdue, openTasks] = await Promise.all([
      prisma.lead.aggregate({ where: { ...deals, closedAt: null }, _count: { _all: true }, _sum: { value: true } }),
      prisma.lead.aggregate({ where: { ...deals, closedWonAt: { gte: monthStart } }, _count: { _all: true }, _sum: { value: true } }),
      prisma.lead.count({ where: { ...deals, closedAt: { gte: monthStart }, closedWonAt: null } }),
      prisma.lead.groupBy({ by: ["stageId"], where: { ...deals, closedAt: null, stageId: { not: null } }, _count: { _all: true }, _sum: { value: true } }),
      scope === "own" ? [] : prisma.lead.groupBy({ by: ["assigneeId"], where: { ...deals, OR: [{ closedAt: null }, { closedWonAt: { gte: monthStart } }] }, _count: { _all: true }, _sum: { value: true } }),
      prisma.lead.findMany({ where: { ...deals, closedAt: null, updatedAt: { lt: new Date(now.getTime() - 7 * DAY) } }, orderBy: { updatedAt: "asc" }, take: 5, select: card }),
      prisma.lead.findMany({ where: { ...deals, closedAt: null, expectedCloseAt: { lt: now } }, orderBy: { expectedCloseAt: "asc" }, take: 5, select: card }),
      prisma.quotation.aggregate({ where: { tenantId, ...quotationScope(req), status: "SENT", OR: [{ validUntil: null }, { validUntil: { gte: now } }] }, _count: { _all: true }, _sum: { totalPaise: true } }),
      prisma.followUpTask.count({ where: { tenantId, status: "PENDING", dueAt: { lt: now }, ...mine } }),
      prisma.agentTask.count({ where: { tenantId, status: { not: "DONE" }, ...mine } }),
    ]);
    const [stages, owners] = await Promise.all([
      prisma.pipelineStage.findMany({ where: { tenantId, id: { in: stageRows.map((row) => row.stageId!) } }, orderBy: [{ pipelineId: "asc" }, { sortOrder: "asc" }], select: { id: true, name: true, color: true } }),
      prisma.user.findMany({ where: { tenantId, id: { in: ownerRows.flatMap((row) => row.assigneeId ?? []) } }, select: { id: true, name: true } }),
    ]);
    res.json({
      success: true,
      data: {
        scope,
        open: { count: open._count._all, value: open._sum.value ?? 0 }, won: { count: won._count._all, value: won._sum.value ?? 0 }, lost,
        quotes: { count: quotes._count._all, valuePaise: quotes._sum.totalPaise ?? 0 }, overdueFollowUps: overdue, openTasks,
        stages: stages.map((stage) => {
          const row = stageRows.find((r) => r.stageId === stage.id)!;
          return { ...stage, count: row._count._all, value: row._sum.value ?? 0 };
        }),
        owners: ownerRows.map((row) => ({ id: row.assigneeId, name: owners.find((o) => o.id === row.assigneeId)?.name ?? null, count: row._count._all, value: row._sum.value ?? 0 }))
          .sort((a, b) => b.value - a.value).slice(0, 10),
        waiting, late,
      },
    });
  } catch (err) { next(err); }
});

// --------------------------------------------------------------- work types
const workTypeSchema = z.object({
  name: z.string().trim().min(1, "Name the work.").max(60),
  teamId: z.string().min(1).max(40).nullable(),
  autoAssign: z.boolean(),
  dueHours: z.number().int().min(1).max(720).nullable(),
}).strict();

async function assertTeam(tenantId: string, teamId: string | null | undefined) {
  if (teamId && !(await prisma.team.findFirst({ where: { id: teamId, tenantId }, select: { id: true } }))) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team not found.");
  }
}
async function assertTypeNameFree(tenantId: string, name: string, exceptId?: string) {
  if (await prisma.workType.findFirst({ where: { tenantId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This kind of work already exists.");
  }
}
const auditType = (req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", id: string, values?: object) =>
  logAudit({ tenantId: req.tenantId!, userId: req.userId!, action, resource: "WorkType", resourceId: id, newValues: values, ...extractRequestMeta(req) });

router.get("/work-types", requirePermission(Permissions.CONVERSATION_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await ensureWorkTypes(req.tenantId!) });
  } catch (err) { next(err); }
});

router.post("/work-types", manageWork, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = workTypeSchema.parse(req.body);
    const tenantId = req.tenantId!;
    const count = await prisma.workType.count({ where: { tenantId } });
    if (count >= 30) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "You can have up to 30 kinds of work.");
    await Promise.all([assertTeam(tenantId, body.teamId), assertTypeNameFree(tenantId, body.name)]);
    const row = await prisma.workType.create({ data: { tenantId, ...body, sortOrder: count } });
    await auditType(req, "CREATE", row.id, body);
    res.status(201).json({ success: true, data: row });
  } catch (err) { next(err); }
});

router.patch("/work-types/:id", manageWork, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = workTypeSchema.partial().parse(req.body);
    const tenantId = req.tenantId!;
    await Promise.all([assertTeam(tenantId, body.teamId), body.name ? assertTypeNameFree(tenantId, body.name, req.params.id) : null]);
    const { count } = await prisma.workType.updateMany({ where: { id: req.params.id, tenantId }, data: body });
    if (!count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Work type not found.");
    await auditType(req, "UPDATE", req.params.id, body);
    res.json({ success: true, data: await prisma.workType.findFirst({ where: { id: req.params.id, tenantId } }) });
  } catch (err) { next(err); }
});

router.delete("/work-types/:id", manageWork, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { count } = await prisma.workType.deleteMany({ where: { id: req.params.id, tenantId: req.tenantId! } });
    if (!count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Work type not found.");
    await auditType(req, "DELETE", req.params.id);
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

// -------------------------------------------------------------- saved views
const viewSchema = z.object({
  name: z.string().trim().min(1, "Name the view.").max(60), pipelineId: z.string().min(1).max(40).nullable().default(null), shared: z.boolean().default(false),
  filters: z.object({ search: z.string().max(80), ownerId: z.string().max(40), status: z.enum(["", "open", "won", "lost"]), tag: z.string().max(40) }).partial().strict(),
}).strict();

router.get("/views", ...crm, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const rows = await prisma.crmView.findMany({ where: { tenantId: req.tenantId!, OR: [{ userId: req.userId! }, { shared: true }] }, orderBy: { createdAt: "asc" }, take: 60 });
    res.json({ success: true, data: rows.map(({ userId, tenantId: _tenantId, ...row }) => ({ ...row, mine: userId === req.userId })) });
  } catch (err) { next(err); }
});

router.post("/views", ...crm, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = viewSchema.parse(req.body);
    const key = { tenantId: req.tenantId!, userId: req.userId! };
    if (body.shared && req.userRole === "AGENT") throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only team leads and admins can share a view.");
    if (body.pipelineId && !(await prisma.pipeline.findFirst({ where: { id: body.pipelineId, tenantId: key.tenantId }, select: { id: true } }))) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Pipeline not found.");
    if ((await prisma.crmView.count({ where: key })) >= 20) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "You can keep up to 20 views. Remove one first.");
    const { name, ...rest } = body;
    const row = await prisma.crmView.upsert({ where: { tenantId_userId_name: { ...key, name } }, create: { ...key, name, ...rest }, update: rest });
    res.status(201).json({ success: true, data: { id: row.id, name: row.name, pipelineId: row.pipelineId, filters: row.filters, shared: row.shared, mine: true } });
  } catch (err) { next(err); }
});

router.delete("/views/:id", ...crm, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { count } = await prisma.crmView.deleteMany({ where: { id: req.params.id, tenantId: req.tenantId!, ...(req.userRole === "BUSINESS_ADMIN" ? { OR: [{ userId: req.userId! }, { shared: true }] } : { userId: req.userId! }) } });
    if (!count) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "View not found.");
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

export default router;
