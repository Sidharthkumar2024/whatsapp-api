import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ scheduler: vi.fn(), create: vi.fn(), close: vi.fn(), track: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: class { constructor(...args: unknown[]) { m.create(...args); } on() { return this; } close() { return m.close(); } } }));
vi.mock("../lib/queue", () => ({ getQueueConnection: () => ({}), getYouTubeLiveChatQueue: () => ({ upsertJobScheduler: m.scheduler }), QueueNames: { YOUTUBE_LIVE_CHAT: "youtube-live-chat" }, trackWorker: m.track }));
vi.mock("./youtubeLiveChatRuntime.service", () => ({ scanYouTubeLiveChat: vi.fn() }));
import { startYouTubeLiveChatWorker, stopYouTubeLiveChatWorker } from "./youtubeLiveChat.worker";
beforeEach(() => { vi.resetAllMocks(); m.scheduler.mockResolvedValue({}); m.close.mockResolvedValue(undefined); });
afterEach(async () => { await stopYouTubeLiveChatWorker(); vi.useRealTimers(); });
it("coalesces starts and runs one bounded scanner with no live action during startup", async () => {
  await Promise.all([startYouTubeLiveChatWorker(), startYouTubeLiveChatWorker()]);
  expect(m.scheduler).toHaveBeenCalledOnce(); expect(m.create).toHaveBeenCalledOnce(); expect(m.create.mock.calls[0][0]).toBe("youtube-live-chat"); expect(m.create.mock.calls[0][2]).toMatchObject({ concurrency: 1 });
  await startYouTubeLiveChatWorker(); expect(m.create).toHaveBeenCalledOnce();
});
it("a shutdown while queue setup is pending cannot start a late worker", async () => {
  let release = () => {}; m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const start = startYouTubeLiveChatWorker(); const stop = stopYouTubeLiveChatWorker(); release(); await Promise.all([start, stop]); expect(m.create).not.toHaveBeenCalled();
});
it("retains one retry on a queue failure and clears it on shutdown", async () => {
  vi.useFakeTimers(); m.scheduler.mockRejectedValueOnce(new Error("queue unavailable")); await startYouTubeLiveChatWorker();
  expect(vi.getTimerCount()).toBe(1); await stopYouTubeLiveChatWorker(); expect(vi.getTimerCount()).toBe(0); expect(m.create).not.toHaveBeenCalled();
});
