import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FlowNode } from "./types";

const mocks = vi.hoisted(() => ({
  waiting: vi.fn(),
  claim: vi.fn(),
  version: vi.fn(),
  execute: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    flowRun: { findMany: mocks.waiting, updateMany: mocks.claim },
    chatbotFlow: { findFirst: vi.fn() },
  },
}));
vi.mock("./engine", () => ({ executeFlowRun: mocks.execute, executeFlowRunSafely: (runId: string) => mocks.execute(runId) }));
vi.mock("./flowVersions.service", () => ({ findFlowVersion: mocks.version }));

import { resumeWaitingFlowRuns } from "./flowWait.service";

const salesTap = "nxb_0a1bb400-4c46-4f60-8a04-f1a9c35ab123_1";
const supportTap = "nxb_0a1bb400-4c46-4f60-8a04-f1a9c35ab123_2";
const staleTap = "nxb_0a1bb400-4c46-4f60-8a04-f1a9c35ab456_1";
const branchNode: FlowNode = {
  id: "buttons", type: "BUTTONS", config: { waitForButtonReply: true },
  branches: { "button:sales": "old-sales", "button:support": "old-support", typed: "old-typed" },
};
const run = {
  id: "run", currentNodeId: branchNode.id, flowId: "flow", flowVersion: 2,
  resumeAt: new Date("2030-01-02T00:00:00Z"), context: '{"original":"value"}',
  trail: JSON.stringify([{
    nodeId: branchNode.id, type: "BUTTONS", at: "2026-10-15T00:00:00.000Z",
    result: { waiting: true, promptButtons: { [salesTap]: { id: "sales", title: "Sales" }, [supportTap]: { id: "support", title: "Support" } } },
  }]),
};
const inbound = { tenantId: "tenant", contactId: "contact", conversationId: "thread", inboundText: "unused" };

describe("resume chatbot reply-button prompts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.waiting.mockResolvedValue([run]);
    mocks.version.mockResolvedValue({ nodes: JSON.stringify([branchNode]) });
    mocks.claim.mockResolvedValue({ count: 1 });
    mocks.execute.mockResolvedValue(undefined);
  });

  it.each([[salesTap, "old-sales", "sales"], [supportTap, "old-support", "support"]])(
    "routes a tap through the tenant's pinned graph and claims the exact prompt",
    async (buttonId, destination, stableId) => {
      expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "button", buttonId } })).toBe(true);
      expect(mocks.waiting).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant", contactId: "contact", conversationId: "thread", status: "WAITING",
          trail: { contains: `"${buttonId}":{` },
        }),
        take: 1,
      }));
      expect(mocks.version).toHaveBeenCalledWith("tenant", "flow", 2);
      const { where, data } = mocks.claim.mock.calls[0][0];
      expect(where).toMatchObject({ tenantId: "tenant", status: "WAITING", currentNodeId: "buttons", trail: run.trail });
      expect(data).toMatchObject({ status: "RUNNING", currentNodeId: destination, resumeAt: null });
      expect(JSON.parse(data.context)).toMatchObject({ original: "value", lastButtonId: stableId, waitingForReply: false });
      expect(mocks.execute).toHaveBeenCalledTimes(1);
      expect(mocks.execute).toHaveBeenCalledWith("run");
    },
  );

  it("keeps stale and duplicate taps from claiming another prompt or starting a bot", async () => {
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "button", buttonId: staleTap } })).toBe(true);
    expect(mocks.claim).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValue({ count: 0 });
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "button", buttonId: salesTap } })).toBe(true);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("routes a typed button label through the typed output of the newest prompt", async () => {
    mocks.waiting.mockResolvedValue([
      run,
      { ...run, id: "newer", trail: run.trail.replace("2026-10-15", "2026-10-16") },
    ]);
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "text", text: "Sales" } })).toBe(true);
    const { where, data } = mocks.claim.mock.calls[0][0];
    expect(where.id).toBe("newer");
    expect(data.currentNodeId).toBe("old-typed");
    expect(JSON.parse(data.context)).toMatchObject({ lastButtonId: null, lastReplyText: "Sales" });
  });

  it("ignores older text and non-prompt interactive replies for branching", async () => {
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "text", text: "old" }, inboundAt: new Date("2026-10-01") })).toBe(false);
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "button", buttonId: "legacy-menu" } })).toBe(false);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it("still resumes a legacy wait with a plain reply", async () => {
    const legacy = { ...run, currentNodeId: "wait", trail: '[{"nodeId":"wait","result":{"waiting":true}}]' };
    mocks.waiting.mockResolvedValueOnce([]).mockResolvedValueOnce([legacy]);
    mocks.version.mockResolvedValue({ nodes: '[{"id":"wait","type":"WAIT_FOR_REPLY","next":"end"}]' });
    expect(await resumeWaitingFlowRuns({ ...inbound, inboundText: "Hello", reply: { kind: "text", text: "Hello" } })).toBe(true);
    expect(mocks.claim.mock.calls[0][0].data).toMatchObject({ status: "RUNNING", currentNodeId: "end" });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.execute).toHaveBeenCalledWith("run");
  });

  it("routes a list row through its own path, up to the tenth", async () => {
    const tap = "nxb_0a1bb400-4c46-4f60-8a04-f1a9c35ab123_10";
    const listNode: FlowNode = { id: "menu", type: "LIST", config: { waitForButtonReply: true }, branches: { "button:row_10": "delivery" } };
    mocks.waiting.mockResolvedValue([{ ...run, currentNodeId: "menu", trail: JSON.stringify([{
      nodeId: "menu", type: "LIST", at: "2026-10-15T00:00:00.000Z",
      result: { waiting: true, promptButtons: { [tap]: { id: "row_10", title: "Delivery" } } },
    }]) }]);
    mocks.version.mockResolvedValue({ nodes: JSON.stringify([listNode]) });
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "button", buttonId: tap } })).toBe(true);
    expect(mocks.claim.mock.calls[0][0].data).toMatchObject({ status: "RUNNING", currentNodeId: "delivery" });
  });

  it("finishes a branch without a destination", async () => {
    mocks.version.mockResolvedValue({ nodes: JSON.stringify([{ ...branchNode, branches: {} }]) });
    expect(await resumeWaitingFlowRuns({ ...inbound, reply: { kind: "button", buttonId: salesTap } })).toBe(true);
    expect(mocks.claim.mock.calls[0][0].data).toMatchObject({ status: "COMPLETED", currentNodeId: null });
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
