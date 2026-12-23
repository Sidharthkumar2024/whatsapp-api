import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ construct: vi.fn(), close: vi.fn(), on: vi.fn(), schedule: vi.fn(), track: vi.fn(), scan: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: class { constructor(...args: any[]) { m.construct(...args); } close = m.close; on = m.on; } }));
vi.mock("../lib/queue", () => ({ getQueueConnection: () => ({ host: "localhost" }), getSocialCommentAutomationQueue: () => ({ upsertJobScheduler: m.schedule }), QueueNames: { SOCIAL_COMMENT_AUTOMATION: "social-comment-automation" }, trackWorker: m.track }));
vi.mock("./socialCommentRuntime.service", () => ({ scanSocialCommentAutomation: m.scan }));
beforeEach(() => { vi.resetModules(); vi.resetAllMocks(); vi.useFakeTimers(); m.close.mockResolvedValue(undefined); m.schedule.mockResolvedValue(undefined); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it("keeps one retention scanner even with provider flag off and awaits shutdown", async () => {
  vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "false"); const worker = await import("./socialCommentAutomation.worker");
  await Promise.all([worker.startSocialCommentAutomationWorker(), worker.startSocialCommentAutomationWorker()]);
  expect(m.schedule).toHaveBeenCalledExactlyOnceWith("social-comment-scan", { every: 30000 }, { name: "social-comment-scan", data: { kind: "scan" } });
  expect(m.construct).toHaveBeenCalledExactlyOnceWith("social-comment-automation", m.scan, { connection: { host: "localhost" }, concurrency: 1 });
  expect(m.scan).not.toHaveBeenCalled(); await worker.stopSocialCommentAutomationWorker(); expect(m.close).toHaveBeenCalledOnce();
});
it("cancels startup after shutdown while scheduler registration is pending", async () => {
  let resolve!: () => void; m.schedule.mockImplementation(() => new Promise<void>(done => { resolve = done; }));
  const worker = await import("./socialCommentAutomation.worker"), starting = worker.startSocialCommentAutomationWorker(), stopping = worker.stopSocialCommentAutomationWorker();
  resolve(); await Promise.all([starting, stopping]); expect(m.construct).not.toHaveBeenCalled();
});
it("retries unavailable Redis and cancels the pending retry on stop", async () => {
  m.schedule.mockRejectedValue(new Error("Redis unavailable")); const worker = await import("./socialCommentAutomation.worker");
  await worker.startSocialCommentAutomationWorker(); await vi.advanceTimersByTimeAsync(30000); expect(m.schedule).toHaveBeenCalledTimes(2);
  await worker.stopSocialCommentAutomationWorker(); await vi.advanceTimersByTimeAsync(60000); expect(m.schedule).toHaveBeenCalledTimes(2); expect(m.construct).not.toHaveBeenCalled();
});
