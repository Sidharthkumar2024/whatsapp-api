import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ context: vi.fn(), transaction: vi.fn(), lock: vi.fn(), list: vi.fn(), create: vi.fn(), segment: vi.fn(), contacts: vi.fn(), dispatch: vi.fn(), rows: [] as Array<Record<string, unknown>> }));
vi.mock("@nexaflow/db", () => ({ prisma: { $transaction: m.transaction } }));
vi.mock("./sms.service", async original => ({ ...await original<typeof import("./sms.service")>(), dispatchToGateway: m.dispatch }));
vi.mock("./smsAccess.service", () => ({ currentSmsContext: m.context, smsConfigFingerprint: vi.fn(), SmsDispatchStopped: class extends Error {} }));
import { scheduleSms } from "./smsSchedule.service";
const input = () => ({ tenantId: "workspace", requestedByUserId: "operator", body: "Approved text", scheduledAt: new Date(Date.now() + 60_000), clientRequestId: "stable-request" });
beforeEach(() => {
  vi.resetAllMocks(); m.rows = []; m.context.mockResolvedValue({ provider: "TWILIO_NATIVE" }); m.segment.mockResolvedValue({ sources: [] }); m.contacts.mockResolvedValue([]);
  m.list.mockImplementation(async () => m.rows); m.create.mockImplementation(async ({ data }: { data: Array<Record<string, unknown>> }) => { m.rows = data.map((row, index) => ({ ...row, id: `scheduled-${index}` })); return { count: data.length }; });
  m.transaction.mockImplementation(async callback => callback({ $executeRaw: m.lock, smsMessage: { findMany: m.list, createMany: m.create }, segment: { findFirst: m.segment }, contact: { findMany: m.contacts } }));
});
it("rejects a native single schedule lacking explicit +country code before an audience read or durable create", async () => {
  await expect(scheduleSms({ ...input(), to: "15005550009" })).rejects.toMatchObject({ statusCode: 400 });
  expect(m.create).not.toHaveBeenCalled(); expect(m.contacts).not.toHaveBeenCalled(); expect(m.dispatch).not.toHaveBeenCalled();
});
it("accepts and normalizes an explicitly international native single schedule without sending", async () => {
  expect(await scheduleSms({ ...input(), to: "+1 (500) 555-0009" })).toMatchObject({ total: 1, scheduled: 1, skipped: 0, messages: [{ to: "+15005550009", status: "SCHEDULED", provider: "TWILIO_NATIVE" }] });
  expect(m.create.mock.calls[0][0].data).toEqual([expect.objectContaining({ tenantId: "workspace", requestedByUserId: "operator", to: "+15005550009" })]); expect(m.dispatch).not.toHaveBeenCalled();
});
it("a mixed native audience queues only valid international recipients and reports all other numbers skipped", async () => {
  m.contacts.mockResolvedValue([{ id: "valid", phoneNumber: "+15005550009" }, { id: "bare", phoneNumber: "15005550008" }, { id: "identity", phoneNumber: "instagram:account:user" }]);
  expect(await scheduleSms({ ...input(), segmentId: "audience" })).toMatchObject({ total: 3, scheduled: 1, skipped: 2, messages: [{ contactId: "valid", to: "+15005550009" }] });
  expect(m.contacts).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "workspace", optedOut: false } })); expect(m.dispatch).not.toHaveBeenCalled();
});
it("rejects an entirely ineligible native audience without adding any scheduled row or guessing a country code", async () => {
  m.contacts.mockResolvedValue([{ id: "bare", phoneNumber: "15005550008" }, { id: "identity", phoneNumber: "telegram:123" }]);
  await expect(scheduleSms({ ...input(), segmentId: "audience" })).rejects.toThrow(/no eligible Twilio native recipients/); expect(m.create).not.toHaveBeenCalled(); expect(m.dispatch).not.toHaveBeenCalled();
});
it("preserves generic single and segment schedules with legacy bare-number formats", async () => {
  m.context.mockResolvedValue({ provider: "GENERIC" }); expect(await scheduleSms({ ...input(), to: "15005550009" })).toMatchObject({ scheduled: 1, skipped: 0, messages: [{ to: "15005550009" }] });
  m.rows = []; m.contacts.mockResolvedValue([{ id: "bare", phoneNumber: "15005550008" }, { id: "identity", phoneNumber: "telegram:123" }]);
  expect(await scheduleSms({ ...input(), segmentId: "audience" })).toMatchObject({ total: 2, scheduled: 1, skipped: 1, messages: [{ to: "15005550008" }] }); expect(m.dispatch).not.toHaveBeenCalled();
});
it("replays an existing bare-number schedule after a provider change without creating or revalidating new work", async () => {
  const same = { ...input(), to: "15005550009" }; m.context.mockResolvedValue({ provider: "GENERIC" }); const first = await scheduleSms(same);
  m.context.mockResolvedValue({ provider: "TWILIO_NATIVE" }); expect(await scheduleSms(same)).toEqual(first); expect(m.create).toHaveBeenCalledTimes(1); expect(m.contacts).not.toHaveBeenCalled(); expect(m.dispatch).not.toHaveBeenCalled();
});
