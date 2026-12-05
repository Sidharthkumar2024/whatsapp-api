import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ construct: vi.fn(), close: vi.fn(), on: vi.fn(), schedule: vi.fn(), track: vi.fn(), scan: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: class {
  constructor(...args: unknown[]) { m.construct(...args); }
  close = m.close;
  on = m.on;
} }));
vi.mock("../lib/queue", () => ({
  getQueueConnection: () => ({ host: "localhost" }),
  getTelegramWorkQueue: () => ({ upsertJobScheduler: m.schedule }),
  QueueNames: { TELEGRAM_WORK: "telegram-work" }, trackWorker: m.track,
}));
vi.mock("./telegramWork.service", () => ({ scanTelegramWork: m.scan }));
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks(); vi.useFakeTimers();
  m.close.mockResolvedValue(undefined); m.schedule.mockResolvedValue(undefined);
});
afterEach(() => { vi.useRealTimers(); });

it("starts one scanner for concurrent starts without directly dispatching a send", async () => {
  const worker = await import("./telegram.worker");
  await Promise.all([worker.startTelegramWorker(), worker.startTelegramWorker()]);
  expect(m.schedule).toHaveBeenCalledExactlyOnceWith("telegram-scan", { every: 10000 }, { name: "telegram-scan", data: { kind: "scan" } });
  expect(m.construct).toHaveBeenCalledExactlyOnceWith("telegram-work", m.scan, { connection: { host: "localhost" }, concurrency: 1 });
  expect(m.scan).not.toHaveBeenCalled();
  await worker.stopTelegramWorker(); expect(m.close).toHaveBeenCalledOnce();
});

it("does not create a worker after stop while scheduler registration is pending", async () => {
  let resolve!: () => void;
  m.schedule.mockImplementation(() => new Promise<void>(done => { resolve = done; }));
  const worker = await import("./telegram.worker");
  const starting = worker.startTelegramWorker(), stopping = worker.stopTelegramWorker();
  resolve(); await Promise.all([starting, stopping]);
  expect(m.construct).not.toHaveBeenCalled();
});

it("recovers unavailable Redis and cancels its pending retry during shutdown", async () => {
  m.schedule.mockRejectedValue(new Error("Redis unavailable"));
  const worker = await import("./telegram.worker");
  await worker.startTelegramWorker(); await vi.advanceTimersByTimeAsync(30000);
  expect(m.schedule).toHaveBeenCalledTimes(2);
  await worker.stopTelegramWorker(); await vi.advanceTimersByTimeAsync(60000);
  expect(m.schedule).toHaveBeenCalledTimes(2); expect(m.construct).not.toHaveBeenCalled();
});
