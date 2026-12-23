import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ scheduler: vi.fn(), construct: vi.fn(), close: vi.fn(), jobs: vi.fn(), process: vi.fn(), track: vi.fn(),
  transaction: vi.fn(), claim: vi.fn(), stopRun: vi.fn(), effects: vi.fn(), markUnknown: vi.fn(), failMessages: vi.fn(), handoff: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: class { constructor(...args: unknown[]) { m.construct(...args); } on() {} close() { return m.close(); } } }));
vi.mock("@nexaflow/db", () => ({ prisma: { nativeAiReplyJob: { findMany: m.jobs }, $transaction: m.transaction } }));
vi.mock("../lib/queue", () => ({ getNativeAiReplyQueue: () => ({ upsertJobScheduler: m.scheduler }), getQueueConnection: () => ({}), QueueNames: { NATIVE_AI_REPLIES: "native-ai-replies" }, trackWorker: m.track }));
vi.mock("./nativeAiReply.service", () => ({ processNativeAiReply: m.process }));
vi.mock("./aiLimits.service", () => ({ handChatToTeam: m.handoff }));
import { reconcileStaleNativeAiReplies, scanNativeAiReplies, startNativeAiReplyWorker, stopNativeAiReplyWorker } from "./nativeAiReply.worker";
beforeEach(() => {
  vi.useFakeTimers(); vi.resetAllMocks(); m.close.mockResolvedValue(undefined); m.scheduler.mockResolvedValue(undefined);
  m.claim.mockResolvedValue({ count: 1 }); m.stopRun.mockResolvedValue({ count: 1 }); m.effects.mockResolvedValue([]);
  m.transaction.mockImplementation(work => work({
    nativeAiReplyJob: { updateMany: m.claim }, flowRun: { updateMany: m.stopRun },
    flowNodeExecution: { findMany: m.effects, updateMany: m.markUnknown }, message: { updateMany: m.failMessages },
  }));
});
afterEach(() => { stopNativeAiReplyWorker(); vi.useRealTimers(); });
it("recovers from startup Redis failure without losing or prematurely processing the DB outbox", async () => {
  m.scheduler.mockRejectedValueOnce(new Error("Redis unavailable"));
  await startNativeAiReplyWorker();
  expect(m.construct).not.toHaveBeenCalled(); expect(m.process).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(m.scheduler).toHaveBeenCalledTimes(2); expect(m.construct).toHaveBeenCalledTimes(1);
  expect(m.track).toHaveBeenCalledTimes(1);
});
it("sweeps a bounded pending outbox and passes its server-stored tenant to the atomic claim", async () => {
  m.jobs.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "one", tenantId: "tenant-one" }, { id: "two", tenantId: "tenant-two" }]);
  await scanNativeAiReplies();
  expect(m.jobs).toHaveBeenLastCalledWith(expect.objectContaining({ where: { status: "PENDING" }, take: 20 }));
  expect(m.process).toHaveBeenNthCalledWith(1, "tenant-one", "one"); expect(m.process).toHaveBeenNthCalledWith(2, "tenant-two", "two");
});
it("shares an in-flight scheduler registration across parallel startup calls", async () => {
  let release!: () => void;
  m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const first = startNativeAiReplyWorker();
  const second = startNativeAiReplyWorker();
  expect(m.scheduler).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([first, second]);
  expect(m.construct).toHaveBeenCalledTimes(1);
  expect(m.track).toHaveBeenCalledTimes(1);
});
it("does not resurrect a consumer when scheduler registration finishes after stop", async () => {
  let release!: () => void;
  m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const pending = startNativeAiReplyWorker();
  stopNativeAiReplyWorker();
  release();
  await pending;
  expect(m.construct).not.toHaveBeenCalled();
  expect(m.track).not.toHaveBeenCalled();
});
it("allows a fresh start after stop without attaching the older pending consumer", async () => {
  let release!: () => void;
  m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const older = startNativeAiReplyWorker();
  stopNativeAiReplyWorker();
  await startNativeAiReplyWorker();
  release();
  await older;
  expect(m.scheduler).toHaveBeenCalledTimes(2);
  expect(m.construct).toHaveBeenCalledTimes(1);
  expect(m.track).toHaveBeenCalledTimes(1);
});
it("cancels a pending startup retry when stopped", async () => {
  m.scheduler.mockRejectedValueOnce(new Error("Redis unavailable"));
  await startNativeAiReplyWorker();
  stopNativeAiReplyWorker();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(m.scheduler).toHaveBeenCalledTimes(1);
  expect(m.construct).not.toHaveBeenCalled();
});

const staleFlowJob = () => ({ id: "route-job", tenantId: "tenant-one", channel: "WEBCHAT", status: "RUNNING", updatedAt: new Date("2026-12-01T00:00:00Z"),
  outboundMessageId: null, flowRunId: "native-run", inboundMessageId: "original-inbound", inboundMessage: { conversationId: "native-chat" } });

it("fails only the stale job's own visual turn and retains uncertain effects for human review", async () => {
  m.jobs.mockResolvedValue([staleFlowJob()]);
  m.effects.mockResolvedValue([{ id: "effect-one", outboundMessageId: "pending-message" }, { id: "effect-two", outboundMessageId: null }]);
  await reconcileStaleNativeAiReplies(new Date("2026-12-02T00:00:00Z"));
  expect(m.stopRun).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: "native-run", tenantId: "tenant-one", channel: "WEBCHAT", nativeSourceMessageId: "original-inbound", nativeTurnId: "route-job", status: { in: ["RUNNING", "WAITING"] } },
    data: expect.objectContaining({ status: "FAILED", nativeExecutionToken: null, resumeAt: null, nativeRevision: { increment: 1 } }),
  }));
  expect(m.markUnknown).toHaveBeenCalledWith({ where: { tenantId: "tenant-one", runId: "native-run", status: "RUNNING", id: { in: ["effect-one", "effect-two"] } }, data: { status: "UNKNOWN" } });
  expect(m.failMessages).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["pending-message"] }, conversation: { tenantId: "tenant-one" }, status: "PENDING" }, data: expect.objectContaining({ status: "FAILED" }) }));
  expect(m.handoff).toHaveBeenCalledExactlyOnceWith("tenant-one", "native-chat", "agent_failed", "WEBCHAT");
  expect(m.process).not.toHaveBeenCalled();
});

it("does not fail effects or pause a newer turn when an older job is reconciled", async () => {
  m.jobs.mockResolvedValue([staleFlowJob()]); m.stopRun.mockResolvedValue({ count: 0 });
  await reconcileStaleNativeAiReplies();
  expect(m.claim).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "UNKNOWN", reason: "worker_interrupted_review_required" } }));
  expect(m.effects).not.toHaveBeenCalled(); expect(m.markUnknown).not.toHaveBeenCalled(); expect(m.failMessages).not.toHaveBeenCalled();
  expect(m.handoff).not.toHaveBeenCalled();
});

it("leaves another scanner's reconciliation claim untouched", async () => {
  m.jobs.mockResolvedValue([staleFlowJob()]); m.claim.mockResolvedValue({ count: 0 });
  await reconcileStaleNativeAiReplies();
  expect(m.stopRun).not.toHaveBeenCalled(); expect(m.effects).not.toHaveBeenCalled(); expect(m.handoff).not.toHaveBeenCalled();
});
