import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ query: vi.fn(), remove: vi.fn(), scheduler: vi.fn(), construct: vi.fn(), close: vi.fn(), track: vi.fn() }));
vi.mock("@nexaflow/db", async importOriginal => ({ ...await importOriginal<typeof import("@nexaflow/db")>(), prisma: { $queryRaw: m.query } }));
vi.mock("bullmq", () => ({ Worker: class { constructor(...args: unknown[]) { m.construct(...args); } on() {} close() { return m.close(); } } }));
vi.mock("../../lib/queue", () => ({
  getFlowQueue: () => ({ removeJobScheduler: m.remove, upsertJobScheduler: m.scheduler }),
  getQueueConnection: () => ({}), QueueNames: { FLOW_DISPATCH: "flow-dispatch" }, trackWorker: m.track,
}));
vi.mock("./nodes", () => ({ nodeRegistry: {} }));
import { startFlowWorker, stopFlowWorker } from "./engine";
beforeEach(() => {
  vi.useFakeTimers(); vi.resetAllMocks();
  m.query.mockResolvedValue([{ value: 1 }]); m.remove.mockResolvedValue(undefined);
  m.scheduler.mockResolvedValue(undefined); m.close.mockResolvedValue(undefined);
});
afterEach(() => { stopFlowWorker(); vi.useRealTimers(); });

it("retries startup after a temporary database outage without needing a process restart", async () => {
  m.query.mockRejectedValueOnce(new Error("DB unavailable"));
  await startFlowWorker();
  expect(m.scheduler).not.toHaveBeenCalled(); expect(m.construct).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(m.query).toHaveBeenCalledTimes(2); expect(m.construct).toHaveBeenCalledTimes(1);
});
it("retries Redis registration while retaining the existing due-run scheduler contract", async () => {
  m.scheduler.mockRejectedValueOnce(new Error("Redis unavailable"));
  await startFlowWorker();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(m.scheduler).toHaveBeenCalledTimes(2);
  expect(m.scheduler).toHaveBeenLastCalledWith("scan", { every: 30_000 }, { name: "scan", data: { kind: "scan" } });
  expect(m.construct).toHaveBeenCalledExactlyOnceWith("flow-dispatch", expect.any(Function), { connection: {}, concurrency: 1 });
});
it("shares one startup across concurrent calls", async () => {
  let release!: () => void;
  m.query.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const first = startFlowWorker(), second = startFlowWorker();
  expect(m.query).toHaveBeenCalledTimes(1);
  release(); await Promise.all([first, second]);
  expect(m.construct).toHaveBeenCalledTimes(1); expect(m.track).toHaveBeenCalledTimes(1);
});
it("does not register or attach a worker after stop during the DB check", async () => {
  let release!: () => void;
  m.query.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const pending = startFlowWorker(); stopFlowWorker();
  release(); await pending;
  expect(m.scheduler).not.toHaveBeenCalled(); expect(m.construct).not.toHaveBeenCalled();
});
it("does not attach a stopped startup when a fresh registration has already completed", async () => {
  let release!: () => void;
  m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const older = startFlowWorker();
  await vi.waitFor(() => expect(m.scheduler).toHaveBeenCalledTimes(1));
  stopFlowWorker(); await startFlowWorker();
  release(); await older;
  expect(m.construct).toHaveBeenCalledTimes(1); expect(m.track).toHaveBeenCalledTimes(1);
});
it("cancels retry timers on shutdown", async () => {
  m.query.mockRejectedValueOnce(new Error("DB unavailable"));
  await startFlowWorker(); stopFlowWorker();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(m.query).toHaveBeenCalledTimes(1); expect(m.construct).not.toHaveBeenCalled();
});
