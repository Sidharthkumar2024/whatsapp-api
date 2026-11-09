import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  userFindMany: vi.fn(),
  userFindFirst: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    agentTask: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
    user: { findMany: mocks.userFindMany, findFirst: mocks.userFindFirst },
  },
}));

import {
  completedAtFor,
  createTask,
  getTask,
  listTasks,
  normalizePriority,
  normalizeStatus,
  setStatus,
} from "./agentTask.service";

function dbTask(over: Record<string, unknown> = {}) {
  return {
    id: "t1",
    tenantId: "ten1",
    title: "Call back",
    description: null,
    assigneeId: "u1",
    status: "TODO",
    priority: "MEDIUM",
    dueAt: null,
    completedAt: null,
    createdById: null,
    createdAt: new Date("2026-06-27T00:00:00.000Z"),
    updatedAt: new Date("2026-06-27T00:00:00.000Z"),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFindMany.mockResolvedValue([{ id: "u1", name: "Ravi" }]);
  mocks.userFindFirst.mockResolvedValue({ id: "u1" });
});

describe("setStatus", () => {
  it("requires the agent to still own the task at the write", async () => {
    mocks.update.mockRejectedValueOnce({ code: "P2025" });
    await expect(setStatus("ten1", "t1", "DONE", "u1")).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "t1", tenantId: "ten1", assigneeId: "u1" },
      data: { status: "DONE", completedAt: expect.any(Date) },
    });
    expect(mocks.userFindMany).not.toHaveBeenCalled();
  });
});

describe("pure normalizers", () => {
  it("normalizeStatus coerces + defaults to TODO", () => {
    expect(normalizeStatus("in_progress")).toBe("IN_PROGRESS");
    expect(normalizeStatus("bogus")).toBe("TODO");
  });
  it("normalizePriority coerces + defaults to MEDIUM", () => {
    expect(normalizePriority("high")).toBe("HIGH");
    expect(normalizePriority(undefined)).toBe("MEDIUM");
  });
  it("completedAtFor is set only when DONE", () => {
    const now = new Date("2026-06-27T12:00:00.000Z");
    expect(completedAtFor("DONE", now)).toBe(now);
    expect(completedAtFor("TODO", now)).toBeNull();
  });
});

describe("createTask", () => {
  it("normalizes priority/status and resolves the assignee name", async () => {
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbTask(a.data));
    const task = await createTask("ten1", {
      title: "Follow up",
      assigneeId: "u1",
      priority: "high",
      status: "weird",
    });
    expect(task.priority).toBe("HIGH");
    expect(task.status).toBe("TODO");
    expect(task.assigneeName).toBe("Ravi");
  });

  it("rejects an assignee outside the active workspace team", async () => {
    mocks.userFindFirst.mockResolvedValue(null);
    await expect(
      createTask("ten1", { title: "Follow up", assigneeId: "outside" }),
    ).rejects.toThrow(/active member/i);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("listTasks / getTask", () => {
  it("resolves assignee names for the list", async () => {
    mocks.findMany.mockResolvedValue([dbTask({ assigneeId: "u1" })]);
    const tasks = await listTasks("ten1");
    expect(tasks[0].assigneeName).toBe("Ravi");
  });
  it("404s for a missing task", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(getTask("ten1", "nope")).rejects.toThrow(/not found/i);
  });

  it("hides another agent's task from an agent viewer", async () => {
    mocks.findFirst.mockResolvedValue(dbTask({ assigneeId: "u2" }));
    await expect(getTask("ten1", "t1", "u1")).rejects.toThrow(/not found/i);
  });
});
