import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { createNotification } from "./notification.service";

// Fire-and-forget: tell an assignee they got a task. Never throws into the
// caller — a notification failure must never break task create/update.
function notifyAssignee(tenantId: string, assigneeId: string, title: string): void {
  void createNotification({
    tenantId,
    userId: assigneeId,
    type: "TASK_ASSIGNED",
    title: `New task: ${title}`,
    linkUrl: "/agent/tasks",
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
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function resolveNames(
  tenantId: string,
  rows: TaskRow[],
): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((r) => r.assigneeId).filter((x): x is string => Boolean(x)))];
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name ?? ""]));
}

export interface ListFilter {
  status?: string;
  assigneeId?: string;
}

export async function listTasks(tenantId: string, filter: ListFilter = {}): Promise<TaskPublic[]> {
  const where: { tenantId: string; status?: string; assigneeId?: string } = { tenantId };
  if (filter.status) where.status = normalizeStatus(filter.status);
  if (filter.assigneeId) where.assigneeId = filter.assigneeId;
  const rows = await prisma.agentTask.findMany({
    where,
    orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
  });
  const names = await resolveNames(tenantId, rows);
  return rows.map((r) => toPublic(r, names));
}

async function findScoped(tenantId: string, id: string): Promise<TaskRow> {
  const row = await prisma.agentTask.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Task not found.");
  }
  return row;
}

export async function getTask(
  tenantId: string,
  id: string,
  viewerId?: string,
): Promise<TaskPublic> {
  const row = await findScoped(tenantId, id);
  if (viewerId && row.assigneeId !== viewerId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Task not found.");
  }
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
      "Assignee must be an active member of this workspace.",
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
}

export async function createTask(tenantId: string, input: CreateTaskInput): Promise<TaskPublic> {
  await assertAssignableMember(tenantId, input.assigneeId);
  const status = normalizeStatus(input.status);
  const row = await prisma.agentTask.create({
    data: {
      tenantId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      assigneeId: input.assigneeId || null,
      priority: normalizePriority(input.priority),
      status,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      completedAt: completedAtFor(status, new Date()),
      createdById: input.createdById || null,
    },
  });
  // Notify the assignee — unless they assigned it to themselves.
  if (row.assigneeId && row.assigneeId !== input.createdById) {
    notifyAssignee(tenantId, row.assigneeId, row.title);
  }
  return toPublic(row, await resolveNames(tenantId, [row]));
}

export interface UpdateTaskInput {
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
): Promise<TaskPublic> {
  const existing = await findScoped(tenantId, id);
  if (input.assigneeId !== undefined) {
    await assertAssignableMember(tenantId, input.assigneeId);
  }
  const data: Record<string, unknown> = {};
  if (input.title !== undefined) data.title = input.title.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.assigneeId !== undefined) data.assigneeId = input.assigneeId || null;
  if (input.priority !== undefined) data.priority = normalizePriority(input.priority);
  if (input.dueAt !== undefined) data.dueAt = input.dueAt ? new Date(input.dueAt) : null;
  if (input.status !== undefined) {
    const status = normalizeStatus(input.status);
    data.status = status;
    data.completedAt = completedAtFor(status, new Date());
  }
  const row = await prisma.agentTask.update({ where: { id }, data });
  // Notify only on a real reassignment to a new, non-null assignee.
  if (
    input.assigneeId !== undefined &&
    row.assigneeId &&
    row.assigneeId !== existing.assigneeId
  ) {
    notifyAssignee(tenantId, row.assigneeId, row.title);
  }
  return toPublic(row, await resolveNames(tenantId, [row]));
}

export async function setStatus(
  tenantId: string,
  id: string,
  status: string,
  viewerId?: string,
): Promise<TaskPublic> {
  const norm = normalizeStatus(status);
  const row = await prisma.agentTask.update({
    where: { id, tenantId, ...(viewerId ? { assigneeId: viewerId } : {}) },
    data: { status: norm, completedAt: completedAtFor(norm, new Date()) },
  }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Task not found.");
    }
    throw error;
  });
  return toPublic(row, await resolveNames(tenantId, [row]));
}

export async function deleteTask(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.agentTask.delete({ where: { id } });
}
