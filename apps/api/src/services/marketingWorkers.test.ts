import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ scheduler: vi.fn(), construct: vi.fn(), close: vi.fn(), rows: vi.fn(), sms: vi.fn(), email: vi.fn(), reconcileSms: vi.fn(), reconcileEmail: vi.fn(), track: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: class { constructor(...args: unknown[]) { m.construct(...args); } on() {} close() { return m.close(); } } }));
vi.mock("@nexaflow/db", () => ({ prisma: { smsMessage: { findMany: m.rows }, emailMarketingDelivery: { findMany: m.rows } } }));
vi.mock("../lib/queue", () => ({ getSmsScheduleQueue: () => ({ upsertJobScheduler: m.scheduler }), getEmailMarketingQueue: () => ({ upsertJobScheduler: m.scheduler }), getQueueConnection: () => ({}), QueueNames: { SMS_SCHEDULES: "sms-schedules", EMAIL_MARKETING: "email-marketing" }, trackWorker: m.track }));
vi.mock("./smsSchedule.service", () => ({ processScheduledSms: m.sms, reconcileStaleSmsSends: m.reconcileSms }));
vi.mock("./emailCampaign.service", () => ({ processEmailDelivery: m.email, reconcileEmailCampaigns: m.reconcileEmail }));
import { scanScheduledSms, startSmsScheduleWorker, stopSmsScheduleWorker } from "./smsSchedule.worker";
import { scanEmailMarketing, startEmailMarketingWorker, stopEmailMarketingWorker } from "./emailCampaign.worker";
beforeEach(() => { vi.useFakeTimers(); vi.resetAllMocks(); m.close.mockResolvedValue(undefined); m.scheduler.mockResolvedValue(undefined); });
afterEach(() => { stopSmsScheduleWorker(); stopEmailMarketingWorker(); vi.useRealTimers(); });
for (const item of [
  { name: "SMS", queue: "sms-schedules", start: startSmsScheduleWorker, stop: stopSmsScheduleWorker, scan: scanScheduledSms, process: m.sms },
  { name: "Email", queue: "email-marketing", start: startEmailMarketingWorker, stop: stopEmailMarketingWorker, scan: scanEmailMarketing, process: m.email },
]) {
  it(`${item.name} retains database outbox through Redis failure and starts one recovered consumer`, async () => {
    m.scheduler.mockRejectedValueOnce(new Error("Redis unavailable")); await item.start(); expect(m.construct).not.toHaveBeenCalled(); expect(item.process).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000); expect(m.scheduler).toHaveBeenCalledTimes(2); expect(m.construct).toHaveBeenCalledTimes(1); expect(m.construct.mock.calls[0][0]).toBe(item.queue);
  });
  it(`${item.name} cannot resurrect a consumer after stop while parallel startup was awaiting Redis`, async () => {
    let release!: () => void; m.scheduler.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const first = item.start(); const second = item.start(); expect(m.scheduler).toHaveBeenCalledTimes(1); item.stop(); release(); await Promise.all([first, second]);
    expect(m.construct).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(60_000); expect(m.scheduler).toHaveBeenCalledTimes(1);
  });
  it(`${item.name} scans a bounded due batch and preserves each persisted tenant for dispatch`, async () => {
    m.rows.mockResolvedValue([{ tenantId: "one", id: "first" }, { tenantId: "two", id: "second" }]); await item.scan();
    expect(m.rows).toHaveBeenCalledWith(expect.objectContaining({ take: 50, select: { id: true, tenantId: true } })); expect(item.process).toHaveBeenNthCalledWith(1, "one", "first"); expect(item.process).toHaveBeenNthCalledWith(2, "two", "second");
  });
}
