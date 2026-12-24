import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ruleFindFirst: vi.fn(),
  ruleFindMany: vi.fn(),
  convFindFirst: vi.fn(),
  convUpdate: vi.fn(),
  userFindFirst: vi.fn(),
  teamFindMany: vi.fn(),
  noteCreate: vi.fn(),
  sendReply: vi.fn(),
  emitConversation: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    automationRule: { findFirst: mocks.ruleFindFirst, findMany: mocks.ruleFindMany },
    conversation: { findFirst: mocks.convFindFirst, update: mocks.convUpdate },
    user: { findFirst: mocks.userFindFirst },
    team: { findMany: mocks.teamFindMany },
    conversationNote: { create: mocks.noteCreate },
  },
}));
vi.mock("./conversationSend.service", () => ({
  sendConversationReply: mocks.sendReply,
}));
vi.mock("../lib/realtime", () => ({ emitToConversation: mocks.emitConversation }));

import { fireAutomation, runAutomationRules, testRule } from "./automationRunner.service";

function dbRule(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    name: "Tag urgent",
    eventType: "MESSAGE_CREATED",
    conditions: [],
    actions: [{ type: "ADD_LABEL", value: "urgent" }],
    active: true,
    ...overrides,
  };
}
function dbConvo(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    labels: ["vip"],
    agentId: null,
    teamId: null,
    isActive: true,
    contactId: "ct1",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("testRule", () => {
  it("404s when the rule is missing", async () => {
    mocks.ruleFindFirst.mockResolvedValue(null);
    await expect(testRule("t1", "r1", "c1", false)).rejects.toThrow(/rule not found/i);
  });

  it("404s when the conversation is missing", async () => {
    mocks.ruleFindFirst.mockResolvedValue(dbRule());
    mocks.convFindFirst.mockResolvedValue(null);
    await expect(testRule("t1", "r1", "c1", false)).rejects.toThrow(/conversation not found/i);
  });

  it("reports no match without applying", async () => {
    mocks.ruleFindFirst.mockResolvedValue(
      dbRule({ conditions: [{ field: "status", operator: "EQUALS", value: "resolved" }] }),
    );
    mocks.convFindFirst.mockResolvedValue(dbConvo({ isActive: true }));
    const res = await testRule("t1", "r1", "c1", true);
    expect(res.matched).toBe(false);
    expect(res.conversationUpdated).toBe(false);
    expect(mocks.convUpdate).not.toHaveBeenCalled();
  });

  it("dry-run (apply=false) matches but does not persist", async () => {
    mocks.ruleFindFirst.mockResolvedValue(dbRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const res = await testRule("t1", "r1", "c1", false);
    expect(res.matched).toBe(true);
    expect(res.conversationUpdated).toBe(false);
    expect(res.applied).toEqual([{ type: "ADD_LABEL", value: "urgent" }]);
    expect(mocks.convUpdate).not.toHaveBeenCalled();
  });

  it("apply=true persists the computed update", async () => {
    mocks.ruleFindFirst.mockResolvedValue(dbRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const res = await testRule("t1", "r1", "c1", true);
    expect(res.conversationUpdated).toBe(true);
    expect(mocks.convUpdate).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1" },
      data: { labels: ["vip", "urgent"] },
    });
  });

  it.each([false, true])("skips unavailable agents in previews and live runs (apply=%s)", async (apply) => {
    const assign = { type: "ASSIGN_AGENT", value: "active-agent" };
    const rejected = { type: "ASSIGN_AGENT", value: "unavailable-agent" };
    const label = { type: "ADD_LABEL", value: "urgent" };
    mocks.ruleFindFirst.mockResolvedValue(dbRule({ actions: [assign, rejected, label] }));
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    mocks.userFindFirst.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "active-agent" ? { id: "active-agent", role: "AGENT", assignedTeamId: null, customRole: null } : null);

    const result = await testRule("t1", "r1", "c1", apply);

    expect(mocks.userFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "unavailable-agent", tenantId: "t1", status: "ACTIVE", role: { in: ["SUPER_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] } },
    }));
    expect(result.applied).toEqual([assign, label]);
    expect(result.skipped).toEqual([rejected]);
    expect(result.conversationUpdated).toBe(apply);
    if (apply) {
      expect(mocks.convUpdate).toHaveBeenCalledWith({
        where: { id: "c1", tenantId: "t1" },
        data: { agentId: "active-agent", labels: ["vip", "urgent"] },
      });
    } else {
      expect(mocks.convUpdate).not.toHaveBeenCalled();
    }
  });
});

describe("runAutomationRules", () => {
  it("refreshes only the scoped conversation after an automatic label is saved", async () => {
    mocks.ruleFindMany.mockResolvedValue([dbRule()]);
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    await runAutomationRules({ tenantId: "t1", eventType: "MESSAGE_CREATED", conversationId: "c1" });
    expect(mocks.emitConversation).toHaveBeenCalledWith("t1", "c1", "conversation:updated", { conversationId: "c1", labels: ["vip", "urgent"] });
    expect(mocks.convUpdate.mock.invocationCallOrder[0]).toBeLessThan(mocks.emitConversation.mock.invocationCallOrder[0]);
    expect(mocks.sendReply).not.toHaveBeenCalled();
  });

  it("does not broadcast a dry-run or a label that is already present", async () => {
    mocks.ruleFindMany.mockResolvedValue([dbRule()]);
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    await runAutomationRules({ tenantId: "t1", eventType: "MESSAGE_CREATED", conversationId: "c1", apply: false });
    expect(mocks.emitConversation).not.toHaveBeenCalled();
    mocks.convFindFirst.mockResolvedValue(dbConvo({ labels: ["vip", "urgent"] }));
    await runAutomationRules({ tenantId: "t1", eventType: "MESSAGE_CREATED", conversationId: "c1" });
    expect(mocks.emitConversation).not.toHaveBeenCalled();
  });

  it("applies only matching rules' actions in one update", async () => {
    const assign = { type: "ASSIGN_TEAM", value: "team_1" };
    const rejected = { type: "ASSIGN_TEAM", value: "other-tenant-team" };
    mocks.ruleFindMany.mockResolvedValue([
      dbRule({ id: "r1", conditions: [], actions: [assign, rejected] }),
      dbRule({
        id: "r2",
        conditions: [{ field: "labels", operator: "CONTAINS", value: "spam" }],
        actions: [{ type: "RESOLVE", value: "" }],
      }),
    ]);
    mocks.convFindFirst.mockResolvedValue(dbConvo({ labels: ["vip"] }));
    mocks.teamFindMany.mockResolvedValue([{ id: "team_1" }]);
    const res = await runAutomationRules({
      tenantId: "t1",
      eventType: "CONVERSATION_CREATED",
      conversationId: "c1",
    });
    expect(res.matchedRules).toEqual([{ id: "r1", name: "Tag urgent" }]);
    expect(res.conversationUpdated).toBe(true);
    expect(res.applied).toEqual([assign]);
    expect(res.skipped).toEqual([rejected]);
    expect(mocks.teamFindMany).toHaveBeenCalledWith({
      where: { id: { in: ["team_1", "other-tenant-team"] }, tenantId: "t1" },
      select: { id: true },
    });
    expect(mocks.convUpdate).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1" },
      data: { teamId: "team_1" },
    });
  });
});

describe("testRule SEND_MESSAGE auto-reply", () => {
  const sendRule = () =>
    dbRule({ actions: [{ type: "SEND_MESSAGE", value: "hello" }] });

  it("sends via the shared service on apply=true and counts it", async () => {
    mocks.ruleFindFirst.mockResolvedValue(sendRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    mocks.sendReply.mockResolvedValue({ message: { id: "m1" }, metaMessageId: "w1" });
    const res = await testRule("t1", "r1", "c1", true);
    expect(mocks.sendReply).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", conversationId: "c1", body: "hello" }),
    );
    expect(res.messagesSent).toBe(1);
  });

  it("does NOT send on a dry-run (apply=false)", async () => {
    mocks.ruleFindFirst.mockResolvedValue(sendRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const res = await testRule("t1", "r1", "c1", false);
    expect(mocks.sendReply).not.toHaveBeenCalled();
    expect(res.messagesSent).toBe(0);
    expect(res.messaging).toEqual([{ type: "SEND_MESSAGE", value: "hello" }]);
  });

  it("caps auto-replies at 3 per run", async () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ type: "SEND_MESSAGE", value: `m${i}` }));
    mocks.ruleFindFirst.mockResolvedValue(dbRule({ actions: five }));
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    mocks.sendReply.mockResolvedValue({});
    const res = await testRule("t1", "r1", "c1", true);
    expect(mocks.sendReply).toHaveBeenCalledTimes(3);
    expect(res.messagesSent).toBe(3);
  });

  it("swallows a send failure without throwing", async () => {
    mocks.ruleFindFirst.mockResolvedValue(sendRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sendReply.mockRejectedValue(new Error("no wallet"));
    const res = await testRule("t1", "r1", "c1", true);
    expect(res.matched).toBe(true);
    expect(res.messagesSent).toBe(0);
    spy.mockRestore();
  });
});

describe("testRule ADD_PRIVATE_NOTE", () => {
  const noteRule = () =>
    dbRule({ actions: [{ type: "ADD_PRIVATE_NOTE", value: "flagged by automation" }] });

  it("creates a system-authored note on apply=true", async () => {
    mocks.ruleFindFirst.mockResolvedValue(noteRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    mocks.noteCreate.mockResolvedValue({ id: "n1" });
    const res = await testRule("t1", "r1", "c1", true);
    expect(mocks.noteCreate).toHaveBeenCalledWith({
      data: { tenantId: "t1", conversationId: "c1", authorId: null, body: "flagged by automation" },
    });
    expect(res.notesAdded).toBe(1);
  });

  it("does NOT create a note on a dry-run (apply=false)", async () => {
    mocks.ruleFindFirst.mockResolvedValue(noteRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const res = await testRule("t1", "r1", "c1", false);
    expect(mocks.noteCreate).not.toHaveBeenCalled();
    expect(res.notesAdded).toBe(0);
    expect(res.notes).toEqual([{ type: "ADD_PRIVATE_NOTE", value: "flagged by automation" }]);
  });
});

describe("testRule SNOOZE", () => {
  const snoozeRule = () => dbRule({ actions: [{ type: "SNOOZE", value: "2" }] });

  it("stamps snoozedUntil on apply=true", async () => {
    mocks.ruleFindFirst.mockResolvedValue(snoozeRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    mocks.convUpdate.mockResolvedValue({});
    const res = await testRule("t1", "r1", "c1", true);
    expect(mocks.convUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "c1" },
        data: expect.objectContaining({ snoozedUntil: expect.any(Date) }),
      }),
    );
    expect(res.snoozedUntil).toBeInstanceOf(Date);
  });

  it("does NOT snooze on a dry-run (apply=false)", async () => {
    mocks.ruleFindFirst.mockResolvedValue(snoozeRule());
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const res = await testRule("t1", "r1", "c1", false);
    expect(res.snoozedUntil).toBeNull();
    expect(res.snooze).toEqual([{ type: "SNOOZE", value: "2" }]);
  });

  it("ignores an invalid hours value", async () => {
    mocks.ruleFindFirst.mockResolvedValue(dbRule({ actions: [{ type: "SNOOZE", value: "abc" }] }));
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    const res = await testRule("t1", "r1", "c1", true);
    expect(res.snoozedUntil).toBeNull();
  });
});

describe("fireAutomation", () => {
  it("runs each event sequentially", async () => {
    mocks.ruleFindMany.mockResolvedValue([]);
    mocks.convFindFirst.mockResolvedValue(dbConvo());
    await fireAutomation({
      tenantId: "t1",
      conversationId: "c1",
      events: ["CONVERSATION_CREATED", "MESSAGE_CREATED"],
    });
    expect(mocks.ruleFindMany).toHaveBeenCalledTimes(2);
  });

  it("never throws when a query fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.ruleFindMany.mockResolvedValue([]);
    mocks.convFindFirst.mockRejectedValue(new Error("db down"));
    await expect(
      fireAutomation({ tenantId: "t1", conversationId: "c1", events: ["MESSAGE_CREATED"] }),
    ).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
