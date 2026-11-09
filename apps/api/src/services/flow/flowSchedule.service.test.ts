import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flow: vi.fn(), conversation: vi.fn(), conversations: vi.fn(),
  run: vi.fn(), runs: vi.fn(), insert: vi.fn(), cancel: vi.fn(), audit: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: {
  chatbotFlow: { findFirst: mocks.flow },
  conversation: { findFirst: mocks.conversation, findMany: mocks.conversations },
  flowRun: { findFirst: mocks.run, findMany: mocks.runs },
  $transaction: (callback: (tx: unknown) => unknown) => callback({
    flowRun: { createMany: mocks.insert, findFirstOrThrow: mocks.run, updateMany: mocks.cancel, findFirst: mocks.run },
    auditLog: { create: mocks.audit },
  }),
} }));

import { cancelFlowSchedule, findScheduleConversations, listFlowSchedules, scheduleFlowRun } from "./flowSchedule.service";

const actor = { tenantId: "tenant-a", flowId: "flow-a", userId: "user-a" };
const dateTime = "2027-01-02T10:30:00.000Z";
const input = { ...actor, conversationId: "conversation-a", dateTime };
const scheduleId = `scheduled_${Date.parse(dateTime)}_${"a".repeat(64)}`;
const run = { id: scheduleId, status: "WAITING", currentNodeId: null, trail: "[]", conversationId: input.conversationId };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
  mocks.flow.mockResolvedValue({ trigger: "scheduled_date", isActive: true, isPublished: true });
  mocks.conversation.mockResolvedValue({ contactId: "contact-a" });
  mocks.run.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe("one-time scheduled flows", () => {
  it("normalizes equal UTC instants into the same durable run, auditing only the winning insert", async () => {
    let saved: typeof run | undefined;
    mocks.insert.mockImplementation(({ data }) => {
      saved = { ...run, ...data };
      mocks.run.mockResolvedValue(saved);
      return { count: 1 };
    });
    const first = await scheduleFlowRun({ ...input, dateTime: "2027-01-02T16:00:00+05:30" });
    const replay = await scheduleFlowRun(input);
    expect(first).toEqual(replay);
    expect(first).toMatchObject({ scheduledAt: dateTime, status: "SCHEDULED", conversationId: input.conversationId });
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      skipDuplicates: true,
      data: expect.objectContaining({ tenantId: actor.tenantId, flowId: actor.flowId, contactId: "contact-a",
        status: "WAITING", resumeAt: new Date(dateTime) }),
    }));
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("returns an already cancelled schedule without recreating it, even after the date passes", async () => {
    vi.setSystemTime(new Date("2027-01-03T00:00:00Z"));
    mocks.run.mockResolvedValue({ ...run, status: "ABORTED" });
    await expect(scheduleFlowRun(input)).resolves.toMatchObject({ status: "ABORTED" });
    expect(mocks.conversation).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("rejects a past date, a draft, and a conversation outside the tenant or eligible channel", async () => {
    await expect(scheduleFlowRun({ ...input, dateTime: "2026-12-31T10:30:00Z" })).rejects.toMatchObject({ statusCode: 400 });
    mocks.flow.mockResolvedValueOnce({ trigger: "scheduled_date", isActive: true, isPublished: false });
    await expect(scheduleFlowRun(input)).rejects.toMatchObject({ statusCode: 409 });
    mocks.conversation.mockResolvedValue(null);
    await expect(scheduleFlowRun(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.conversation).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: input.conversationId, tenantId: actor.tenantId, channel: "WHATSAPP",
        isActive: true, contact: { tenantId: actor.tenantId, optedOut: false } }),
    }));
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("only cancels an unstarted, waiting schedule in the workspace and does not duplicate the audit on retry", async () => {
    mocks.cancel.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    mocks.run.mockResolvedValue({ ...run, status: "ABORTED" });
    await expect(cancelFlowSchedule({ ...actor, scheduleId })).resolves.toMatchObject({ status: "ABORTED" });
    await expect(cancelFlowSchedule({ ...actor, scheduleId })).resolves.toMatchObject({ status: "ABORTED" });
    expect(mocks.cancel).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: scheduleId, tenantId: actor.tenantId, flowId: actor.flowId, status: "WAITING", currentNodeId: null, trail: "[]" },
    }));
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("reports a lost cancellation race and prevents cancelling a regular or foreign run", async () => {
    mocks.cancel.mockResolvedValue({ count: 0 });
    mocks.run.mockResolvedValueOnce({ ...run, status: "RUNNING" });
    await expect(cancelFlowSchedule({ ...actor, scheduleId })).rejects.toMatchObject({ statusCode: 409 });
    await expect(cancelFlowSchedule({ ...actor, scheduleId })).rejects.toMatchObject({ statusCode: 404 });
    await expect(cancelFlowSchedule({ ...actor, scheduleId: "regular-run" })).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.cancel).toHaveBeenCalledTimes(2);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("lists schedules scoped by workspace and flow and keeps conversation search eligible", async () => {
    mocks.runs.mockResolvedValue([run]);
    mocks.conversations.mockResolvedValue([]);
    await expect(listFlowSchedules(actor.tenantId, actor.flowId)).resolves.toMatchObject({
      items: [{ id: scheduleId, scheduledAt: dateTime, status: "SCHEDULED", contact: null }],
    });
    expect(mocks.runs).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: actor.tenantId, flowId: actor.flowId, id: { startsWith: "scheduled_" } },
    }));
    await findScheduleConversations(actor.tenantId, actor.flowId, "asha");
    expect(mocks.conversations).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({
      tenantId: actor.tenantId, channel: "WHATSAPP", contact: expect.objectContaining({ optedOut: false, OR: expect.any(Array) }),
    }) }));
  });
});
