import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { createNotification } from "./notification.service";
import { normalizeAgentWorkforceConfig } from "./agentWorkforce.service";

// Fire-and-forget: tell a member about a task. Never throws into the
// caller — a notification failure must never break task create/update.
function notify(tenantId: string, userId: string, taskId: string, title: string, body?: string): void {
  void createNotification({
    tenantId,
    userId,
    type: "TASK_ASSIGNED",
    title: title.slice(0, 200),
    body: body?.slice(0, 300),
    linkUrl: `/agent-tasks?task=${taskId}`,
  }).catch(() => undefined);
}

// =====================================================================
// Agent Tasks — internal to-dos assigned to support agents. assigneeId is a
// scalar User id resolved to a display name in the service (relation-free).
// normalizeStatus / normalizePriority / completedAtFor are pure + unit-tested.
// =====================================================================

export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const;
export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Pure: coerce to a valid status (default TODO). */
export function normalizeStatus(v: unknown): TaskStatus {
  const s = String(v ?? "").toUpperCase();
  return (TASK_STATUSES as readonly string[]).includes(s) ? (s as TaskStatus) : "TODO";
}
/** Pure: coerce to a valid priority (default MEDIUM). */
export function normalizePriority(v: unknown): TaskPriority {
  const p = String(v ?? "").toUpperCase();
  return (TASK_PRIORITIES as readonly string[]).includes(p) ? (p as TaskPriority) : "MEDIUM";
}
/** Pure: completion timestamp is set iff the task is DONE. */
export function completedAtFor(status: TaskStatus, now: Date): Date | null {
  return status === "DONE" ? now : null;
}

export interface TaskPublic {
  id: string;
  title: string;
  description: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  status: string;
  priority: string;
  dueAt: string | null;
  completedAt: string | null;
  workTypeId: string | null;
  workTypeName: string | null;
  contactId: string | null;
  contactName: string | null;
  conversationId: string | null;
  leadId: string | null;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  assigneeId: string | null;
  status: string;
  priority: string;
  dueAt: Date | null;
  completedAt: Date | null;
  workTypeId: string | null;
  workType?: { name: string } | null;
  contactId: string | null;
  conversationId: string | null;
  leadId: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toPublic(row: TaskRow, names: Map<string, string>): TaskPublic {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    assigneeId: row.assigneeId,
    assigneeName: row.assigneeId ? names.get(row.assigneeId) ?? null : null,
    status: row.status,
    priority: row.priority,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    workTypeId: row.workTypeId,
    workTypeName: row.workType?.name ?? null,
    contactId: row.contactId,
    contactName: row.contactId ? names.get(row.contactId) ?? null : null,
    conversationId: row.conversationId,
    leadId: row.leadId,
    createdById: row.createdById,
    createdByName: row.createdById ? names.get(row.createdById) ?? null : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function resolveNames(
  tenantId: string,
  rows: TaskRow[],
): Promise<Map<string, string>> {
  const pick = (...values: Array<string | null>) => values.filter((x): x is string => Boolean(x));
  const userIds = [...new Set(rows.flatMap((r) => pick(r.assigneeId, r.createdById)))];
  const contactIds = [...new Set(rows.flatMap((r) => pick(r.contactId)))];
  const [users, contacts] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { tenantId, id: { in: userIds } }, select: { id: true, name: true } }) : [],
    contactIds.length ? prisma.contact.findMany({ where: { tenantId, id: { in: contactIds } }, select: { id: true, name: true } }) : [],
  ]);
  return new Map([...users, ...contacts].map((row) => [row.id, row.name ?? ""]));
}

export interface ListFilter {
  status?: string;
  assigneeId?: string;
  leadId?: string;
  conversationId?: string;
}

/** Whose tasks the caller sees. Missing = the whole account. */
export interface TaskViewer { userId: string; teamId?: string | null }

/** Agents: tasks given to or made by them. Team-limited leads: their team's too. */
export function taskViewer(actor: { userRole?: string; userId?: string; customRole?: { chatScope: string; teamId?: string | null } | null }): TaskViewer | undefined {
  const userId = actor.userId ?? "";
  if (actor.userRole === "AGENT" || actor.customRole?.chatScope === "assigned") return { userId };
  return actor.customRole?.chatScope === "team" ? { userId, teamId: actor.customRole.teamId } : undefined;
}

async function viewerWhere(tenantId: string, viewer?: TaskViewer): Promise<{ OR?: Prisma.AgentTaskWhereInput[] }> {
  if (!viewer) return {};
  const OR: Prisma.AgentTaskWhereInput[] = [{ assigneeId: viewer.userId }, { createdById: viewer.userId }];
  if (viewer.teamId) {
    const team = await prisma.user.findMany({ where: { tenantId, assignedTeamId: viewer.teamId }, select: { id: true } });
    OR.push({ assigneeId: { in: team.map((member) => member.id) } }, { assigneeId: null, workType: { is: { teamId: viewer.teamId } } });
  }
  return { OR };
}

const withType = { workType: { select: { name: true } } } as const;

export async function listTasks(tenantId: string, filter: ListFilter = {}, viewer?: TaskViewer): Promise<TaskPublic[]> {
  const where: Prisma.AgentTaskWhereInput = { tenantId, ...(await viewerWhere(tenantId, viewer)) };
  if (filter.status) where.status = normalizeStatus(filter.status);
  if (filter.assigneeId) where.assigneeId = filter.assigneeId;
  if (filter.leadId) where.leadId = filter.leadId;
  if (filter.conversationId) where.conversationId = filter.conversationId;
  const rows = await prisma.agentTask.findMany({
    where,
    include: withType,
    orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
    take: 500,
  });
  const names = await resolveNames(tenantId, rows);
  return rows.map((r) => toPublic(r, names));
}

async function findScoped(tenantId: string, id: string, viewer?: TaskViewer): Promise<TaskRow> {
  const row = await prisma.agentTask.findFirst({ where: { id, tenantId, ...(await viewerWhere(tenantId, viewer)) }, include: withType });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Task not found.");
  }
  return row;
}

export async function getTask(
  tenantId: string,
  id: string,
  viewer?: TaskViewer,
): Promise<TaskPublic> {
  const row = await findScoped(tenantId, id, viewer);
  return toPublic(row, await resolveNames(tenantId, [row]));
}

async function assertAssignableMember(
  tenantId: string,
  assigneeId: string | null | undefined,
): Promise<void> {
  if (!assigneeId) return;
  const member = await prisma.user.findFirst({
    where: {
      id: assigneeId,
      tenantId,
      role: { in: ["AGENT", "TEAM_LEAD"] },
      status: "ACTIVE",
    },
    select: { id: true },
  });
  if (!member) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Assignee must be an active member of this account.",
    );
  }
}

export interface CreateTaskInput {
  title: string;
  description?: string | null;
  assigneeId?: string | null;
  priority?: string;
  dueAt?: string | null;
  status?: string;
  createdById?: string | null;
  workTypeId?: string | null;
  contactId?: string | null;
  conversationId?: string | null;
  leadId?: string | null;
}

interface Candidate { id: string; available: boolean; open: number; lastAt: Date | null }

/** Pure: people at work first, then the fewest open tasks, then whoever waited longest. */
export function chooseAssignee(candidates: Candidate[]): string | null {
  const order = [...candidates].sort((a, b) =>
    Number(b.available) - Number(a.available) || a.open - b.open || (a.lastAt?.getTime() ?? 0) - (b.lastAt?.getTime() ?? 0));
  return order[0]?.id ?? null;
}

/** The next person for a work type: its team, or the whole staff when it has none. */
async function pickAssignee(tenantId: string, teamId: string | null): Promise<string | null> {
  const members = await prisma.user.findMany({
    where: { tenantId, status: "ACTIVE", role: { in: ["AGENT", "TEAM_LEAD"] }, ...(teamId ? { assignedTeamId: teamId } : {}) },
    orderBy: { createdAt: "asc" }, select: { id: true, agentWorkforceConfig: true },
  });
  if (!members.length) return null;
  const ids = members.map((member) => member.id);
  const [open, last] = await Promise.all([
    prisma.agentTask.groupBy({ by: ["assigneeId"], where: { tenantId, assigneeId: { in: ids }, status: { not: "DONE" } }, _count: { _all: true } }),
    prisma.agentTask.groupBy({ by: ["assigneeId"], where: { tenantId, assigneeId: { in: ids } }, _max: { assignedAt: true } }),
  ]);
  return chooseAssignee(members.map((member) => {
    const config = normalizeAgentWorkforceConfig(member.agentWorkforceConfig);
    return {
      id: member.id,
      available: config.acceptsNewAssignments && config.availability !== "OFFLINE",
      open: open.find((row) => row.assigneeId === member.id)?._count._all ?? 0,
      lastAt: last.find((row) => row.assigneeId === member.id)?._max.assignedAt ?? null,
    };
  }));
}

/**
 * A keyword or event rule asks for a task: "bug" in a chat goes to the
 * developers. A chat keeps one open task per work type, so a customer who
 * writes again adds nothing.
 */
export async function createTaskFromRule(tenantId: string, conversationId: string, workTypeId: string): Promise<TaskPublic | null> {
  const [conversation, workType, open] = await Promise.all([
    prisma.conversation.findFirst({
      where: { id: conversationId, tenantId },
      select: { contactId: true, contact: { select: { name: true } }, messages: { where: { direction: "INBOUND" }, orderBy: { createdAt: "desc" }, take: 1, select: { content: true } } },
    }),
    prisma.workType.findFirst({ where: { id: workTypeId, tenantId }, select: { id: true, name: true } }),
    prisma.agentTask.findFirst({ where: { tenantId, conversationId, workTypeId, status: { not: "DONE" } }, select: { id: true } }),
  ]);
  if (!conversation || !workType || open) return null;
  return createTask(tenantId, {
    title: `${workType.name}: ${conversation.contact.name || "customer"}`.slice(0, 200),
    description: conversation.messages[0]?.content?.slice(0, 2000) || null,
    workTypeId, conversationId, contactId: conversation.contactId,
  });
}

export async function createTask(tenantId: string, input: CreateTaskInput): Promise<TaskPublic> {
  await assertAssignableMember(tenantId, input.assigneeId);
  const workType = input.workTypeId ? await prisma.workType.findFirst({ where: { id: input.workTypeId, tenantId } }) : null;
  if (input.workTypeId && !workType) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Work type not found.");
  // Nobody named: the work type decides. An explicit null leaves it open.
  const assigneeId = input.assigneeId !== undefined ? input.assigneeId || null
    : workType?.autoAssign ? await pickAssignee(tenantId, workType.teamId) : null;
  const now = new Date();
  const dueAt = input.dueAt ? new Date(input.dueAt) : input.dueAt === undefined && workType?.dueHours ? new Date(now.getTime() + workType.dueHours * 3_600_000) : null;
  const status = normalizeStatus(input.status);
  const row = await prisma.agentTask.create({
    data: {
      tenantId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      assigneeId,
      assignedAt: assigneeId ? now : null,
      workTypeId: workType?.id ?? null,
      contactId: input.contactId || null,
      conversationId: input.conversationId || null,
      leadId: input.leadId || null,
      priority: normalizePriority(input.priority),
      status,
      dueAt,
      completedAt: completedAtFor(status, now),
      createdById: input.createdById || null,
    },
    include: withType,
  });
  // Notify the assignee — unless they assigned it to themselves.
  if (row.assigneeId && row.assigneeId !== input.createdById) {
    notify(tenantId, row.assigneeId, row.id, `New task: ${row.title}`);
  }
  return toPublic(row, await resolveNames(tenantId, [row]));
}

export interface UpdateTaskInput {
  workTypeId?: string | null;
  title?: string;
  description?: string | null;
  assigneeId?: string | null;
  priority?: string;
  status?: string;
  dueAt?: string | null;
}

export async function updateTask(
  tenantId: string,
  id: string,
  input: UpdateTaskInput,
  viewer?: TaskViewer,
): Promise<TaskPublic> {
  const existing = await findScoped(tenantId, id, viewer);
  if (input.assigneeId !== undefined) {
    await assertAssignableMember(tenantId, input.assigneeId);
  }
  const data: Record<string, unknown> = {};
  if (input.title !== undefined) data.title = input.title.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.assigneeId !== undefined) {
    data.assigneeId = input.assigneeId || null;
    if (input.assigneeId && input.assigneeId !== existing.assigneeId) data.assignedAt = new Date();
  }
  if (input.workTypeId !== undefined) {
    if (input.workTypeId && !(await prisma.workType.findFirst({ where: { id: input.workTypeId, tenantId }, select: { id: true } }))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Work type not found.");
    }
    data.workTypeId = input.workTypeId || null;
  }
  if (input.priority !== undefined) data.priority = normalizePriority(input.priority);
  if (input.dueAt !== undefined) data.dueAt = input.dueAt ? new Date(input.dueAt) : null;
  if (input.status !== undefined) {
    const status = normalizeStatus(input.status);
    data.status = status;
    data.completedAt = completedAtFor(status, new Date());
  }
  const row = await prisma.agentTask.update({ where: { id, tenantId }, data, include: withType });
  // Notify only on a real reassignment to a new, non-null assignee.
  if (
    input.assigneeId !== undefined &&
    row.assigneeId &&
    row.assigneeId !== existing.assigneeId
  ) {
    notify(tenantId, row.assigneeId, row.id, `New task: ${row.title}`);
  }
  return toPublic(row, await resolveNames(tenantId, [row]));
}

export async function setStatus(
  tenantId: string,
  id: string,
  status: string,
  viewer?: TaskViewer,
  actorId?: string,
): Promise<TaskPublic> {
  const norm = normalizeStatus(status);
  const before = await findScoped(tenantId, id, viewer);
  const row = await prisma.agentTask.update({
    // Checked again at the write: the task may have moved to someone else.
    where: { id, tenantId, ...(await viewerWhere(tenantId, viewer)) },
    data: { status: norm, completedAt: completedAtFor(norm, new Date()) },
    include: withType,
  }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Task not found.");
    }
    throw error;
  });
  // Whoever asked for the work hears when it is finished.
  if (norm === "DONE" && before.status !== "DONE" && row.createdById && row.createdById !== actorId) {
    notify(tenantId, row.createdById, row.id, `Done: ${row.title}`);
  }
  return toPublic(row, await resolveNames(tenantId, [row]));
}

export interface TaskCommentPublic { id: string; body: string; authorName: string | null; createdAt: string }

export async function listTaskComments(tenantId: string, taskId: string): Promise<TaskCommentPublic[]> {
  const rows = await prisma.agentTaskComment.findMany({ where: { tenantId, taskId }, orderBy: { createdAt: "asc" }, take: 200 });
  const users = await prisma.user.findMany({
    where: { tenantId, id: { in: [...new Set(rows.flatMap((row) => row.authorId ?? []))] } }, select: { id: true, name: true },
  });
  return rows.map((row) => ({
    id: row.id, body: row.body, authorName: users.find((user) => user.id === row.authorId)?.name ?? null, createdAt: row.createdAt.toISOString(),
  }));
}

/** Add a note and tell the other people on the task. */
export async function addTaskComment(tenantId: string, taskId: string, authorId: string, body: string, viewer?: TaskViewer) {
  const task = await findScoped(tenantId, taskId, viewer);
  const comment = await prisma.agentTaskComment.create({ data: { tenantId, taskId, authorId, body } });
  for (const userId of new Set([task.assigneeId, task.createdById])) {
    if (userId && userId !== authorId) notify(tenantId, userId, taskId, `Comment on: ${task.title}`, body);
  }
  return comment;
}

export async function deleteTask(tenantId: string, id: string, viewer?: TaskViewer): Promise<void> {
  await findScoped(tenantId, id, viewer);
  await prisma.agentTask.delete({ where: { id, tenantId } });
}
