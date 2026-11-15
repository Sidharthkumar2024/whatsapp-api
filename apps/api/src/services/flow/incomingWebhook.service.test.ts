import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  flowRun: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), createMany: vi.fn() },
  chatbotFlow: { findMany: vi.fn() },
  contact: { findFirst: vi.fn() },
}));
vi.mock("@nexaflow/db", () => ({
  prisma: { $transaction: (work: (client: typeof tx) => unknown) => work(tx) },
}));

import { acceptIncomingFlowWebhook } from "./incomingWebhook.service";

const event = { tenantId: "tenant-a", contactId: "contact-a", eventId: "event-1", triggerName: "new_booking" };

beforeEach(() => {
  vi.resetAllMocks();
  tx.flowRun.findUnique.mockResolvedValue(null);
  tx.contact.findFirst.mockResolvedValue({ id: event.contactId });
  tx.chatbotFlow.findMany.mockResolvedValue([{ id: "flow-a" }]);
  tx.flowRun.createMany.mockResolvedValue({ count: 1 });
});

describe("incoming flow webhooks", () => {
  it("saves a due run with exact tenant, contact and named trigger scope", async () => {
    const result = await acceptIncomingFlowWebhook({ ...event, vars: { source: "spoofed", count: 3 } });
    expect(result).toEqual({ runId: expect.stringMatching(/^webhook_[a-f0-9]{64}$/), duplicate: false });
    expect(tx.contact.findFirst).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", id: "contact-a" }, select: { id: true },
    });
    expect(tx.chatbotFlow.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-a", isActive: true, trigger: "incoming_webhook", triggerKeywords: { has: "new_booking" } },
    }));
    const [{ data, skipDuplicates }] = tx.flowRun.createMany.mock.calls[0];
    expect(skipDuplicates).toBe(true);
    expect(data).toMatchObject({ id: result.runId, tenantId: "tenant-a", flowId: "flow-a", status: "WAITING", resumeAt: expect.any(Date) });
    expect(JSON.parse(data.context)).toEqual({ source: "incoming_webhook", count: 3, eventId: "event-1", triggerName: "new_booking" });
  });

  it("returns a concurrent winner and rejects reuse for a different contact", async () => {
    tx.flowRun.createMany.mockResolvedValue({ count: 0 });
    tx.flowRun.findUniqueOrThrow.mockResolvedValue({ contactId: event.contactId });
    const replay = await acceptIncomingFlowWebhook(event);
    expect(replay.duplicate).toBe(true);
    expect(tx.flowRun.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: replay.runId, tenantId: event.tenantId }, select: { contactId: true },
    });
    tx.flowRun.findUnique.mockResolvedValue({ contactId: event.contactId });
    await expect(acceptIncomingFlowWebhook({ ...event, contactId: "different" })).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.flowRun.createMany).toHaveBeenCalledTimes(1);
  });

  it("rejects ambiguous names without inserting a run", async () => {
    tx.chatbotFlow.findMany.mockResolvedValue([{ id: "flow-a" }, { id: "flow-b" }]);
    await expect(acceptIncomingFlowWebhook(event)).rejects.toMatchObject({ statusCode: 409 });
    expect(tx.flowRun.createMany).not.toHaveBeenCalled();
  });
});
