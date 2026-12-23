import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ scheduler: vi.fn(), construct: vi.fn(), close: vi.fn(), rows: vi.fn(), process: vi.fn(), reconcile: vi.fn(), track: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: class { constructor(...args: unknown[]) { m.construct(...args); } on() {} close() { return m.close(); } } }));
vi.mock("@nexaflow/db", () => ({ prisma: { commentReplyLog: { findMany: m.rows } } }));
vi.mock("../lib/queue", () => ({ getCommentAutomationQueue: () => ({ upsertJobScheduler: m.scheduler }), getQueueConnection: () => ({}), QueueNames: { COMMENT_AUTOMATION: "comment-automation" }, trackWorker: m.track }));
vi.mock("./enhancedCommentAutomation.service", () => ({ processEnhancedCommentReply: m.process, reconcileStaleEnhancedComments: m.reconcile }));
import { scanEnhancedCommentReplies, startCommentAutomationWorker, stopCommentAutomationWorker } from "./commentAutomation.worker";
beforeEach(() => { vi.useFakeTimers(); vi.resetAllMocks(); m.close.mockResolvedValue(undefined); m.scheduler.mockResolvedValue(undefined); m.reconcile.mockResolvedValue(undefined); });
afterEach(() => { stopCommentAutomationWorker(); vi.useRealTimers(); });

it("retains durable comment work through Redis startup failure and attaches one recovered consumer", async () => {
  m.scheduler.mockRejectedValueOnce(new Error("Redis unavailable"));
  await startCommentAutomationWorker();
  expect(m.construct).not.toHaveBeenCalled(); expect(m.process).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(m.scheduler).toHaveBeenCalledTimes(2); expect(m.construct).toHaveBeenCalledTimes(1); expect(m.track).toHaveBeenCalledTimes(1);
});
it("cannot resurrect a consumer when parallel startup completes after shutdown", async () => {
  let release!: () => void;
  m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const first = startCommentAutomationWorker(); const second = startCommentAutomationWorker();
  expect(m.scheduler).toHaveBeenCalledTimes(1);
  stopCommentAutomationWorker(); release(); await Promise.all([first, second]);
  expect(m.construct).not.toHaveBeenCalled(); expect(m.track).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000); expect(m.scheduler).toHaveBeenCalledTimes(1);
});
it("processes only a bounded pending batch with each row's persisted tenant", async () => {
  m.rows.mockResolvedValue([{ tenantId: "workspace-one", id: "comment-one" }, { tenantId: "workspace-two", id: "comment-two" }]);
  await scanEnhancedCommentReplies();
  expect(m.reconcile).toHaveBeenCalledTimes(1);
  expect(m.rows).toHaveBeenCalledWith({ where: { processingStatus: "PENDING" }, orderBy: { createdAt: "asc" }, take: 20, select: { tenantId: true, id: true } });
  expect(m.process).toHaveBeenNthCalledWith(1, "workspace-one", "comment-one"); expect(m.process).toHaveBeenNthCalledWith(2, "workspace-two", "comment-two");
});
