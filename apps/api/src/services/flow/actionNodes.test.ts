import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  contactFindFirst: vi.fn(),
  contactUpdate: vi.fn(),
  conversationFindFirst: vi.fn(),
  conversationUpdate: vi.fn(),
  noteCreate: vi.fn(),
  userFindFirst: vi.fn(),
  teamFindFirst: vi.fn(),
  leadFindFirst: vi.fn(),
  leadUpdate: vi.fn(),
  pickNextAgent: vi.fn(),
  getBusinessHours: vi.fn(),
  isWithinBusinessHours: vi.fn(),
  createNotification: vi.fn(),
  notifyTenantRoles: vi.fn(),
  dispatchLeadStageChange: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    contact: { findFirst: mocks.contactFindFirst, update: mocks.contactUpdate },
    conversation: { findFirst: mocks.conversationFindFirst, update: mocks.conversationUpdate },
    conversationNote: { create: mocks.noteCreate },
    user: { findFirst: mocks.userFindFirst },
    team: { findFirst: mocks.teamFindFirst },
    lead: { findFirst: mocks.leadFindFirst, update: mocks.leadUpdate },
  },
}));
vi.mock("../routing.service", () => ({ pickNextAgent: mocks.pickNextAgent }));
vi.mock("../businessHours.service", () => ({
  getBusinessHours: mocks.getBusinessHours,
  isWithinBusinessHours: mocks.isWithinBusinessHours,
}));
vi.mock("../notification.service", () => ({
  createNotification: mocks.createNotification,
  notifyTenantRoles: mocks.notifyTenantRoles,
}));
vi.mock("./flowTrigger.service", () => ({ dispatchLeadStageChange: mocks.dispatchLeadStageChange }));

import { actionFlowNodeHandlers, pickWeightedPath, previewActionNode, stickyPoint } from "./actionNodes";
import type { FlowExecutionContext, FlowNode } from "./types";

const ctx = (over: Partial<FlowExecutionContext> = {}): FlowExecutionContext => ({
  tenantId: "t1",
  flowId: "f1",
  runId: "r1",
  contactId: "c1",
  conversationId: "conv1",
  vars: { name: "Asha" },
  ...over,
});
const run = (node: FlowNode, c = ctx()) => actionFlowNodeHandlers[node.type].run(node, c);

beforeEach(() => vi.clearAllMocks());

describe("weighted paths", () => {
  const paths = [{ id: "a", weight: 70 }, { id: "b", weight: 30 }];
  it("maps points to paths by weight", () => {
    expect(pickWeightedPath(paths, 0)?.id).toBe("a");
    expect(pickWeightedPath(paths, 0.69)?.id).toBe("a");
    expect(pickWeightedPath(paths, 0.7)?.id).toBe("b");
    expect(pickWeightedPath(paths, 0.999)?.id).toBe("b");
    expect(pickWeightedPath([], 0.5)).toBeNull();
  });

  it("keeps a contact on the same A/B path", async () => {
    const node: FlowNode = {
      id: "split", type: "AB_SPLIT", config: { paths },
      branches: { "path:a": "nodeA", "path:b": "nodeB" },
    };
    const first = await run(node);
    for (let i = 0; i < 5; i++) expect((await run(node)).nextNodeId).toBe(first.nextNodeId);
    expect(stickyPoint("f1", "split", "c1")).toBe(stickyPoint("f1", "split", "c1"));
    expect(stickyPoint("f1", "split", "c1")).not.toBe(stickyPoint("f1", "split", "c2"));
  });

  it("follows next when no paths are configured", async () => {
    const result = await run({ id: "r", type: "RANDOMIZER", config: {}, next: "fallback" });
    expect(result.nextNodeId).toBe("fallback");
  });
});

describe("GO_TO_STEP", () => {
  it("jumps to the target and rejects self-targets", async () => {
    expect((await run({ id: "g", type: "GO_TO_STEP", config: { targetNodeId: "n5" } })).nextNodeId).toBe("n5");
    await expect(run({ id: "g", type: "GO_TO_STEP", config: { targetNodeId: "g" } })).rejects.toThrow(/itself/);
    await expect(run({ id: "g", type: "GO_TO_STEP", config: {} })).rejects.toThrow(/target/);
  });
});

describe("BUSINESS_HOURS_CHECK", () => {
  const node: FlowNode = { id: "h", type: "BUSINESS_HOURS_CHECK", config: {}, branches: { open: "o", closed: "c" } };
  it("treats disabled hours as open", async () => {
    mocks.getBusinessHours.mockResolvedValue({ enabled: false, timezone: "UTC", schedule: [] });
    expect((await run(node)).nextNodeId).toBe("o");
    expect(mocks.isWithinBusinessHours).not.toHaveBeenCalled();
  });
  it("routes closed outside hours", async () => {
    mocks.getBusinessHours.mockResolvedValue({ enabled: true, timezone: "UTC", schedule: [] });
    mocks.isWithinBusinessHours.mockReturnValue(false);
    expect((await run(node)).nextNodeId).toBe("c");
    expect(mocks.getBusinessHours).toHaveBeenCalledWith("t1");
  });
});

describe("SET_VARIABLE", () => {
  it("sets an interpolated run variable", async () => {
    const result = await run({ id: "v", type: "SET_VARIABLE", config: { name: "greeting", value: "Hi {{name}}" }, next: "n" });
    expect(result.vars).toEqual({ greeting: "Hi Asha" });
    expect(mocks.contactUpdate).not.toHaveBeenCalled();
  });
  it("saves to the contact within the tenant", async () => {
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", customFields: '{"city":"Pune"}' });
    await run({ id: "v", type: "SET_VARIABLE", config: { name: "plan", value: "gold", saveToContact: true } });
    expect(mocks.contactFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "c1", tenantId: "t1" } }));
    expect(mocks.contactUpdate).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1" },
      data: { customFields: JSON.stringify({ city: "Pune", plan: "gold" }) },
    });
  });
  it("rejects unsafe names", async () => {
    await expect(run({ id: "v", type: "SET_VARIABLE", config: { name: "__proto__.x", value: "1" } })).rejects.toThrow();
  });
});

describe("REMOVE_TAG and UPDATE_CONTACT", () => {
  it("removes only the configured tag", async () => {
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", tags: ["vip", "lead"] });
    await run({ id: "t", type: "REMOVE_TAG", config: { tag: "vip" } });
    expect(mocks.contactUpdate).toHaveBeenCalledWith({ where: { id: "c1", tenantId: "t1" }, data: { tags: ["lead"] } });
  });
  it("skips an invalid email without writing", async () => {
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", customFields: null });
    const result = await run({ id: "u", type: "UPDATE_CONTACT", config: { email: "not-an-email" } });
    expect(result.trail).toEqual({ skipped: "invalid email" });
    expect(mocks.contactUpdate).not.toHaveBeenCalled();
  });
  it("writes name and custom fields", async () => {
    mocks.contactFindFirst.mockResolvedValue({ id: "c1", customFields: null });
    await run({ id: "u", type: "UPDATE_CONTACT", config: { name: "{{name}} K", fields: { city: "Delhi", "bad key": "x" } } });
    expect(mocks.contactUpdate).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1" },
      data: { name: "Asha K", customFields: JSON.stringify({ city: "Delhi" }) },
    });
  });
});

describe("ASSIGN", () => {
  it("refuses an agent from another workspace", async () => {
    mocks.userFindFirst.mockResolvedValue(null);
    const result = await run({ id: "a", type: "ASSIGN", config: { mode: "agent", agentId: "other" } });
    expect(mocks.userFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1" }) }));
    expect(result.trail).toMatchObject({ skipped: expect.stringMatching(/not found/) });
    expect(mocks.conversationUpdate).not.toHaveBeenCalled();
  });
  it("assigns a team round-robin", async () => {
    mocks.teamFindFirst.mockResolvedValue({ id: "team1" });
    mocks.pickNextAgent.mockResolvedValue("agent9");
    await run({ id: "a", type: "ASSIGN", config: { mode: "team", teamId: "team1" } });
    expect(mocks.pickNextAgent).toHaveBeenCalledWith("t1", { teamId: "team1", conversationId: "conv1" });
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv1", tenantId: "t1" },
      data: { agentId: "agent9", teamId: "team1" },
    });
  });
});

describe("team actions", () => {
  it("adds a system note to a tenant conversation", async () => {
    mocks.conversationFindFirst.mockResolvedValue({ id: "conv1" });
    await run({ id: "n", type: "ADD_NOTE", config: { text: "Asked for {{name}}" } });
    expect(mocks.noteCreate).toHaveBeenCalledWith({ data: { tenantId: "t1", conversationId: "conv1", authorId: null, body: "Asked for Asha" } });
  });
  it("notifies the assigned agent, else admins and leads", async () => {
    mocks.conversationFindFirst.mockResolvedValueOnce({ agentId: "ag1" });
    await run({ id: "n", type: "NOTIFY_AGENT", config: { title: "Help" } });
    expect(mocks.createNotification).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", userId: "ag1", title: "Help" }));
    mocks.conversationFindFirst.mockResolvedValueOnce({ agentId: null });
    mocks.notifyTenantRoles.mockResolvedValue(2);
    expect((await run({ id: "n", type: "NOTIFY_AGENT", config: {} })).trail).toEqual({ notified: 2 });
  });
  it("sets chat status open or done only", async () => {
    await run({ id: "s", type: "SET_CHAT_STATUS", config: { status: "done" } });
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({ where: { id: "conv1", tenantId: "t1" }, data: { isActive: false } });
    await expect(run({ id: "s", type: "SET_CHAT_STATUS", config: { status: "archived" } })).rejects.toThrow();
  });
});

describe("MOVE_DEAL_STAGE", () => {
  it("moves the open deal and fires the stage trigger", async () => {
    mocks.leadFindFirst.mockResolvedValue({ id: "l1", status: "NEW", contactId: "c1", tenantId: "t1" });
    mocks.leadUpdate.mockResolvedValue({ id: "l1", status: "QUALIFIED", contactId: "c1", tenantId: "t1" });
    const result = await run({ id: "m", type: "MOVE_DEAL_STAGE", config: { status: "QUALIFIED" } });
    expect(mocks.leadFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1", contactId: "c1" }) }));
    expect(mocks.dispatchLeadStageChange).toHaveBeenCalledWith(expect.objectContaining({ id: "l1" }), "NEW");
    expect(result.vars).toEqual({ leadId: "l1", leadStatus: "QUALIFIED" });
  });
  it("rejects unknown stages", async () => {
    await expect(run({ id: "m", type: "MOVE_DEAL_STAGE", config: { status: "MAYBE" } })).rejects.toThrow();
  });
});

describe("previewActionNode", () => {
  it("previews variables and jumps without touching data", () => {
    expect(previewActionNode({ id: "v", type: "SET_VARIABLE", config: { name: "x", value: "{{name}}" } }, { name: "Ravi" }))
      .toMatchObject({ vars: { x: "Ravi" } });
    expect(previewActionNode({ id: "g", type: "GO_TO_STEP", config: { targetNodeId: "n2" } }, {})?.nextNodeId).toBe("n2");
    expect(previewActionNode({ id: "x", type: "MESSAGE", config: {} }, {})).toBeNull();
  });
});
