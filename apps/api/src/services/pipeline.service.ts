/**
 * Sales pipeline v2: several pipelines per tenant, each with its own stages
 * (name, colour, win chance), Won and Lost pinned last, custom deal fields,
 * a deal timeline and reports.
 *
 * Deals are Lead rows. Every stage maps to a LeadStatus and moving a deal
 * keeps Lead.status in step, so older screens, reports, chatbots and the
 * "deal stage changed" trigger keep working. A tenant's default "Sales"
 * pipeline is created on first use, and existing leads are placed into it by
 * their status.
 */
import { prisma, Prisma, LeadStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

type Tx = Prisma.TransactionClient;
export type StageKind = "OPEN" | "WON" | "LOST";

export const DEFAULT_STAGES: Array<{ name: string; color: string; winPercent: number; kind: StageKind; status: LeadStatus }> = [
  { name: "New lead", color: "#64748b", winPercent: 10, kind: "OPEN", status: "NEW" },
  { name: "Contacted", color: "#0ea5e9", winPercent: 25, kind: "OPEN", status: "QUALIFIED" },
  { name: "Quote sent", color: "#8b5cf6", winPercent: 50, kind: "OPEN", status: "PROPOSAL_SENT" },
  { name: "Negotiation", color: "#f59e0b", winPercent: 75, kind: "OPEN", status: "NEGOTIATION" },
  { name: "Won", color: "#16a34a", winPercent: 100, kind: "WON", status: "CLOSED_WON" },
  { name: "Lost", color: "#dc2626", winPercent: 0, kind: "LOST", status: "CLOSED_LOST" },
];

/** Which default stage an old-style status lands in when leads are backfilled. */
const STATUS_TO_DEFAULT_STAGE: Record<LeadStatus, number> = {
  NEW: 0, QUALIFIED: 1, PROPOSAL_SENT: 2, NEGOTIATION: 3, NEGOTIATION_FAILED: 5, CLOSED_WON: 4, CLOSED_LOST: 5,
};

export interface StageInput { id?: string; name: string; color: string; winPercent: number; kind: StageKind }

/** Pure: a pipeline needs open stages first, then exactly one Won and one Lost, last. */
export function validateStages(stages: StageInput[]): string | null {
  if (stages.length < 3) return "Add at least one open stage plus Won and Lost.";
  if (stages.length > 20) return "A pipeline can have up to 20 stages.";
  const names = stages.map((s) => s.name.trim().toLowerCase());
  if (names.some((n) => !n)) return "Every stage needs a name.";
  if (new Set(names).size !== names.length) return "Stage names must be different.";
  const kinds = stages.map((s) => s.kind);
  if (kinds.filter((k) => k === "WON").length !== 1 || kinds.filter((k) => k === "LOST").length !== 1) {
    return "Keep exactly one Won and one Lost stage.";
  }
  if (kinds[kinds.length - 2] !== "WON" || kinds[kinds.length - 1] !== "LOST") return "Won and Lost stay at the end.";
  if (stages.some((s) => !Number.isInteger(s.winPercent) || s.winPercent < 0 || s.winPercent > 100)) {
    return "Win chance must be between 0 and 100.";
  }
  if (stages.some((s) => !/^#[0-9a-fA-F]{6}$/.test(s.color))) return "Use a colour like #22c55e.";
  return null;
}

function statusForNewStage(kind: StageKind, index: number): LeadStatus {
  if (kind === "WON") return "CLOSED_WON";
  if (kind === "LOST") return "CLOSED_LOST";
  return index === 0 ? "NEW" : "QUALIFIED";
}

async function lockTenant(tx: Tx, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pipeline:${tenantId}`}, 0))`;
}

async function createWithStages(tx: Tx, tenantId: string, name: string, isDefault: boolean) {
  const count = await tx.pipeline.count({ where: { tenantId } });
  const pipeline = await tx.pipeline.create({ data: { tenantId, name, isDefault, sortOrder: count } });
  const stages = [];
  for (const [i, st] of DEFAULT_STAGES.entries()) {
    stages.push(await tx.pipelineStage.create({ data: { tenantId, pipelineId: pipeline.id, sortOrder: i, ...st } }));
  }
  return { pipeline, stages };
}

/**
 * The tenant's default pipeline, created on first use. Leads without a stage
 * are placed by status into the default pipeline. Safe to call on every read.
 */
export async function ensureDefaultPipeline(tenantId: string) {
  const existing = await prisma.pipeline.findFirst({ where: { tenantId, isDefault: true }, select: { id: true } });
  const unplaced = await prisma.lead.count({ where: { tenantId, stageId: null } });
  if (existing && unplaced === 0) return existing.id;
  return prisma.$transaction(async (tx) => {
    await lockTenant(tx, tenantId);
    let def = await tx.pipeline.findFirst({ where: { tenantId, isDefault: true }, include: { stages: { orderBy: { sortOrder: "asc" } } } });
    if (!def) {
      const created = await createWithStages(tx, tenantId, "Sales", true);
      def = { ...created.pipeline, stages: created.stages };
    }
    const byStatus = new Map<LeadStatus, string>();
    for (const [status, idx] of Object.entries(STATUS_TO_DEFAULT_STAGE) as Array<[LeadStatus, number]>) {
      const match = def.stages.find((s) => s.status === status) ?? def.stages[Math.min(idx, def.stages.length - 1)];
      byStatus.set(status, match.id);
    }
    const now = new Date();
    for (const [status, stageId] of byStatus) {
      await tx.lead.updateMany({
        where: { tenantId, stageId: null, status },
        data: { pipelineId: def.id, stageId, stageEnteredAt: now },
      });
    }
    return def.id;
  });
}

export async function listPipelines(tenantId: string) {
  await ensureDefaultPipeline(tenantId);
  return prisma.pipeline.findMany({
    where: { tenantId },
    orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }],
    include: { stages: { orderBy: { sortOrder: "asc" } }, _count: { select: { leads: true } } },
  });
}

export async function createPipeline(tenantId: string, name: string) {
  return prisma.$transaction(async (tx) => {
    await lockTenant(tx, tenantId);
    const { pipeline } = await createWithStages(tx, tenantId, name.trim(), false);
    return pipeline;
  });
}

export async function updatePipeline(tenantId: string, id: string, data: { name?: string; isDefault?: boolean }) {
  return prisma.$transaction(async (tx) => {
    const p = await tx.pipeline.findFirst({ where: { id, tenantId } });
    if (!p) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Pipeline not found.");
    if (data.isDefault) await tx.pipeline.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } });
    return tx.pipeline.update({ where: { id }, data: { name: data.name?.trim(), isDefault: data.isDefault || undefined } });
  });
}

export async function deletePipeline(tenantId: string, id: string) {
  const p = await prisma.pipeline.findFirst({ where: { id, tenantId }, include: { _count: { select: { leads: true } } } });
  if (!p) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Pipeline not found.");
  if (p.isDefault) throw new ApiError(ErrorCodes.CONFLICT, 409, "Make another pipeline the default before deleting this one.");
  if (p._count.leads > 0) throw new ApiError(ErrorCodes.CONFLICT, 409, "Move or delete this pipeline's deals first.");
  await prisma.pipeline.delete({ where: { id } });
}

/** Replaces a pipeline's stages in order. Stages that still hold deals can't be removed. */
export async function saveStages(tenantId: string, pipelineId: string, stages: StageInput[]) {
  const problem = validateStages(stages);
  if (problem) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, problem);
  return prisma.$transaction(async (tx) => {
    const current = await tx.pipelineStage.findMany({ where: { tenantId, pipelineId }, include: { _count: { select: { leads: true } } } });
    if (current.length === 0 && !(await tx.pipeline.findFirst({ where: { id: pipelineId, tenantId } }))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Pipeline not found.");
    }
    const keep = new Set(stages.map((s) => s.id).filter(Boolean));
    for (const s of stages) if (s.id && !current.some((c) => c.id === s.id)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unknown stage.");
    const removed = current.filter((c) => !keep.has(c.id));
    const busy = removed.find((c) => c._count.leads > 0);
    if (busy) throw new ApiError(ErrorCodes.CONFLICT, 409, `Move the deals out of “${busy.name}” before removing it.`);
    // A kept stage can't change kind while it holds deals (it would change their status).
    for (const s of stages) {
      const was = current.find((c) => c.id === s.id);
      if (was && was.kind !== s.kind && was._count.leads > 0) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `“${was.name}” has deals, so it can't switch between open, Won and Lost.`);
      }
    }
    await tx.pipelineStage.deleteMany({ where: { id: { in: removed.map((r) => r.id) }, tenantId } });
    for (const [i, s] of stages.entries()) {
      const data = { name: s.name.trim(), color: s.color, winPercent: s.kind === "WON" ? 100 : s.kind === "LOST" ? 0 : s.winPercent, kind: s.kind, sortOrder: i };
      if (s.id) await tx.pipelineStage.update({ where: { id: s.id }, data });
      else await tx.pipelineStage.create({ data: { ...data, tenantId, pipelineId, status: statusForNewStage(s.kind, i) } });
    }
    return tx.pipelineStage.findMany({ where: { tenantId, pipelineId }, orderBy: { sortOrder: "asc" } });
  });
}

// ---------------------------------------------------------------------------
// Deals
// ---------------------------------------------------------------------------

export interface Actor { type: "user" | "automation" | "api"; userId?: string | null }

/**
 * Moves a deal to a stage (any pipeline of the tenant). Won/Lost stamp the
 * close dates; Lost needs a reason; moving back out of Won/Lost reopens it.
 * Writes the timeline and fires "deal stage changed" chatbots.
 */
export async function moveDeal(tenantId: string, leadId: string, toStageId: string, actor: Actor, opts: { lostReason?: string | null; onlyAssigneeId?: string } = {}) {
  const result = await prisma.$transaction(async (tx) => {
    const [lead, stage] = await Promise.all([
      tx.lead.findFirst({ where: { id: leadId, tenantId, ...(opts.onlyAssigneeId ? { assigneeId: opts.onlyAssigneeId } : {}) } }),
      tx.pipelineStage.findFirst({ where: { id: toStageId, tenantId }, include: { pipeline: { select: { name: true } } } }),
    ]);
    if (!lead) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Deal not found.");
    if (!stage) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Stage not found.");
    if (lead.stageId === stage.id) return { lead, stage, changed: false, previousStatus: lead.status };
    const reason = opts.lostReason?.trim();
    if (stage.kind === "LOST" && !reason) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Say why the deal was lost.");
    const now = new Date();
    const wasClosed = lead.status === "CLOSED_WON" || lead.status === "CLOSED_LOST" || lead.status === "NEGOTIATION_FAILED";
    const updated = await tx.lead.update({
      where: { id: lead.id },
      data: {
        pipelineId: stage.pipelineId, stageId: stage.id, stageEnteredAt: now, status: stage.status,
        closedAt: stage.kind === "OPEN" ? null : now,
        closedWonAt: stage.kind === "WON" ? now : stage.kind === "OPEN" ? null : lead.closedWonAt,
        lostReason: stage.kind === "LOST" ? reason!.slice(0, 200) : null,
        probability: stage.winPercent / 100,
      },
    });
    const kind = stage.kind === "WON" ? "won" : stage.kind === "LOST" ? "lost" : wasClosed ? "reopened" : "stage";
    await tx.leadActivity.create({
      data: {
        tenantId, leadId: lead.id, kind, fromStageId: lead.stageId, toStageId: stage.id,
        note: stage.kind === "LOST" ? reason!.slice(0, 200) : null, actorType: actor.type, actorUserId: actor.userId ?? null,
      },
    });
    return { lead: updated, stage, changed: true, previousStatus: lead.status };
  });
  if (result.changed) {
    const { dispatchFlowTriggers } = await import("./flow/flowTrigger.service");
    void dispatchFlowTriggers({
      tenantId, trigger: "lead_stage_changed", contactId: result.lead.contactId,
      initialVars: {
        leadId: result.lead.id, previousStatus: result.previousStatus, leadStatus: result.lead.status,
        stageName: result.stage.name, pipelineName: result.stage.pipeline.name,
      },
    });
  }
  return result.lead;
}

/** Keeps the stage in step when an older path changes only Lead.status. */
export async function syncStageFromStatus(tenantId: string, leadId: string, status: LeadStatus) {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, tenantId }, select: { pipelineId: true, stage: { select: { status: true } } } });
  if (!lead || lead.stage?.status === status) return;
  const pipelineId = lead.pipelineId ?? (await ensureDefaultPipeline(tenantId));
  const stage = await prisma.pipelineStage.findFirst({ where: { tenantId, pipelineId, status }, orderBy: { sortOrder: "asc" } })
    ?? await prisma.pipelineStage.findFirst({
      where: { tenantId, pipelineId, kind: status === "CLOSED_WON" ? "WON" : status === "CLOSED_LOST" || status === "NEGOTIATION_FAILED" ? "LOST" : "OPEN" },
      orderBy: { sortOrder: "asc" },
    });
  if (stage) await prisma.lead.updateMany({ where: { id: leadId, tenantId }, data: { pipelineId, stageId: stage.id, stageEnteredAt: new Date() } });
}

// ---------------------------------------------------------------------------
// Reports (pure)
// ---------------------------------------------------------------------------

export interface ReportDeal {
  value: number | null; stageId: string | null; status: string; assigneeId: string | null;
  createdAt: Date; closedWonAt: Date | null; closedAt: Date | null; lostReason: string | null;
}
export interface ReportStage { id: string; name: string; kind: string; winPercent: number }

export function pipelineReport(stages: ReportStage[], deals: ReportDeal[], stageDurations: Array<{ stageId: string; ms: number }>) {
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const open = deals.filter((d) => stageById.get(d.stageId ?? "")?.kind === "OPEN");
  const won = deals.filter((d) => d.status === "CLOSED_WON");
  const lost = deals.filter((d) => d.status === "CLOSED_LOST" || d.status === "NEGOTIATION_FAILED");
  const v = (d: ReportDeal) => d.value ?? 0;
  const winDays = won.filter((d) => d.closedWonAt).map((d) => (d.closedWonAt!.getTime() - d.createdAt.getTime()) / 86_400_000);
  const lostReasons = new Map<string, number>();
  for (const d of lost) {
    const r = (d.lostReason || "No reason given").trim();
    lostReasons.set(r, (lostReasons.get(r) ?? 0) + 1);
  }
  const perAgent = new Map<string, { open: number; won: number; wonValue: number }>();
  for (const d of deals) {
    const k = d.assigneeId ?? "unassigned";
    const row = perAgent.get(k) ?? { open: 0, won: 0, wonValue: 0 };
    if (stageById.get(d.stageId ?? "")?.kind === "OPEN") row.open += 1;
    if (d.status === "CLOSED_WON") { row.won += 1; row.wonValue += v(d); }
    perAgent.set(k, row);
  }
  return {
    openValue: open.reduce((a, d) => a + v(d), 0),
    weightedValue: Math.round(open.reduce((a, d) => a + v(d) * (stageById.get(d.stageId!)!.winPercent / 100), 0) * 100) / 100,
    wonValue: won.reduce((a, d) => a + v(d), 0),
    wonCount: won.length,
    lostCount: lost.length,
    winRate: won.length + lost.length > 0 ? Math.round((won.length / (won.length + lost.length)) * 100) : null,
    avgDaysToWin: winDays.length ? Math.round((winDays.reduce((a, b) => a + b, 0) / winDays.length) * 10) / 10 : null,
    byStage: stages.map((s) => {
      const inStage = deals.filter((d) => d.stageId === s.id);
      const times = stageDurations.filter((t) => t.stageId === s.id).map((t) => t.ms / 86_400_000);
      return {
        stageId: s.id, name: s.name, kind: s.kind, count: inStage.length, value: inStage.reduce((a, d) => a + v(d), 0),
        avgDaysInStage: times.length ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10 : null,
      };
    }),
    perAgent: [...perAgent.entries()].map(([assigneeId, r]) => ({ assigneeId, ...r })),
    lostReasons: [...lostReasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

/** Time spent in each stage, from the timeline: each move closes the previous stage's stay. */
export function stageDurationsFrom(activities: Array<{ leadId: string; toStageId: string | null; createdAt: Date }>, now = new Date()) {
  const byLead = new Map<string, Array<{ toStageId: string | null; createdAt: Date }>>();
  for (const a of activities) {
    const list = byLead.get(a.leadId) ?? [];
    list.push(a);
    byLead.set(a.leadId, list);
  }
  const out: Array<{ stageId: string; ms: number }> = [];
  for (const list of byLead.values()) {
    list.sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
    for (const [i, a] of list.entries()) {
      if (!a.toStageId) continue;
      const end = list[i + 1]?.createdAt ?? now;
      out.push({ stageId: a.toStageId, ms: Math.max(0, end.getTime() - a.createdAt.getTime()) });
    }
  }
  return out;
}
