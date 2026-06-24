import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ruleFindFirst: vi.fn(),
  ruleFindMany: vi.fn(),
  convFindFirst: vi.fn(),
  convUpdate: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    automationRule: { findFirst: mocks.ruleFindFirst, findMany: mocks.ruleFindMany },
    conversation: { findFirst: mocks.convFindFirst, update: mocks.convUpdate },
  },
}));

import { runAutomationRules, testRule } from "./automationRunner.service";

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
      where: { id: "c1" },
      data: { labels: ["vip", "urgent"] },
    });
  });
});

describe("runAutomationRules", () => {
  it("applies only matching rules' actions in one update", async () => {
    mocks.ruleFindMany.mockResolvedValue([
      dbRule({ id: "r1", conditions: [], actions: [{ type: "ASSIGN_TEAM", value: "team_1" }] }),
      dbRule({
        id: "r2",
        conditions: [{ field: "labels", operator: "CONTAINS", value: "spam" }],
        actions: [{ type: "RESOLVE", value: "" }],
      }),
    ]);
    mocks.convFindFirst.mockResolvedValue(dbConvo({ labels: ["vip"] }));
    const res = await runAutomationRules({
      tenantId: "t1",
      eventType: "CONVERSATION_CREATED",
      conversationId: "c1",
    });
    expect(res.matchedRules).toEqual([{ id: "r1", name: "Tag urgent" }]);
    expect(res.conversationUpdated).toBe(true);
    expect(mocks.convUpdate).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { teamId: "team_1" },
    });
  });
});
