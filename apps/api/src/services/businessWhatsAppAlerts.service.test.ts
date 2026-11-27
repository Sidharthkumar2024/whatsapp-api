import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  createMany: vi.fn(),
  findPending: vi.fn(),
  updateMany: vi.fn(),
  findAppointment: vi.fn(),
  recipients: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  Prisma: { DbNull: null },
  prisma: {
    appointment: { findFirst: mocks.findAppointment },
    whatsAppBusinessAlertOutbox: {
      createMany: mocks.createMany,
      findMany: mocks.findPending,
      updateMany: mocks.updateMany,
    },
  },
}));
vi.mock("../lib/queue", () => ({ getBusinessWhatsAppAlertQueue: () => ({ add: mocks.add }) }));
vi.mock("./whatsappNotification.service", () => ({
  businessNotificationRecipientIds: mocks.recipients,
  notifyTenantBusinessEvent: mocks.notify,
}));

import {
  enqueueBusinessWhatsAppAlert,
  enqueuePendingBusinessWhatsAppAlerts,
  processBusinessWhatsAppAlert,
} from "./businessWhatsAppAlerts.service";

const order = {
  tenantId: "tenant-1",
  eventType: "SHOPIFY_ORDER" as const,
  referenceId: "store-1:123",
  details: "Shopify order #123",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.recipients.mockResolvedValue(["user-1"]);
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("operational alerts queue", () => {
  it("does not schedule delivery before a business admin opts in", async () => {
    mocks.recipients.mockResolvedValue([]);
    await enqueueBusinessWhatsAppAlert(order);
    expect(mocks.createMany).not.toHaveBeenCalled();
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it("persists the initial recipient snapshot and deduplicates within the tenant before using Redis", async () => {
    await enqueueBusinessWhatsAppAlert(order);
    mocks.recipients.mockResolvedValue(["user-2"]);
    await enqueueBusinessWhatsAppAlert(order);
    await enqueueBusinessWhatsAppAlert({ ...order, tenantId: "tenant-2" });

    expect(mocks.createMany).toHaveBeenNthCalledWith(1, {
      data: { id: expect.any(String), tenantId: "tenant-1", payload: { ...order, recipientIds: ["user-1"] } },
      skipDuplicates: true,
    });
    const [initial, replay, otherTenant] = mocks.createMany.mock.calls.map(([{ data }]) => data);
    expect(initial.id).toBe(replay.id);
    expect(replay.payload.recipientIds).toEqual(["user-2"]);
    expect(initial.id).not.toBe(otherTenant.id);
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it("leaves a failed Redis handoff pending and retries the exact original payload and ID", async () => {
    const snapshot = { ...order, recipientIds: ["user-1"] };
    mocks.findPending.mockResolvedValue([{ id: "original-id", payload: snapshot }]);
    mocks.add.mockRejectedValueOnce(new Error("Redis unavailable")).mockResolvedValueOnce({ id: "original-id" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await enqueuePendingBusinessWhatsAppAlerts();
      expect(mocks.findPending).toHaveBeenCalledWith(expect.objectContaining({
        where: { enqueuedAt: null, nextAttemptAt: { lte: expect.any(Date) } },
        take: 25,
      }));
      expect(mocks.updateMany).toHaveBeenCalledTimes(1);
      expect(mocks.updateMany).toHaveBeenLastCalledWith({
        where: { id: "original-id", enqueuedAt: null, nextAttemptAt: { lte: expect.any(Date) } },
        data: { nextAttemptAt: expect.any(Date) },
      });

      // The next due sweep receives the same persisted record. Preferences may have changed since creation.
      mocks.recipients.mockResolvedValue(["user-2"]);
      await enqueuePendingBusinessWhatsAppAlerts();
      expect(mocks.add).toHaveBeenNthCalledWith(1, "SHOPIFY_ORDER", snapshot, { jobId: "original-id" });
      expect(mocks.add).toHaveBeenNthCalledWith(2, "SHOPIFY_ORDER", snapshot, { jobId: "original-id" });
      expect(mocks.updateMany).toHaveBeenCalledTimes(3);
      expect(mocks.updateMany).toHaveBeenLastCalledWith({
        where: { id: "original-id", enqueuedAt: null },
        data: { enqueuedAt: expect.any(Date), payload: null },
      });
      expect(mocks.add.mock.invocationCallOrder[1]).toBeLessThan(mocks.updateMany.mock.invocationCallOrder[2]);
      expect(mocks.recipients).not.toHaveBeenCalled();
      expect(mocks.notify).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("skips a handoff when another worker has taken the lease", async () => {
    mocks.findPending.mockResolvedValue([{ id: "taken", payload: { ...order, recipientIds: ["user-1"] } }]);
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    await enqueuePendingBusinessWhatsAppAlerts();
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.add).not.toHaveBeenCalled();
  });

  it("rechecks that the reminder still belongs to a confirmed appointment at the queued time", async () => {
    const at = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const reminder = {
      ...order,
      eventType: "APPOINTMENT_REMINDER" as const,
      referenceId: `appointment-1:${at}`,
      appointment: { id: "appointment-1", scheduledAt: at },
      recipientIds: ["user-1"],
    };
    mocks.findAppointment.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "appointment-1" });
    await processBusinessWhatsAppAlert(reminder);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.findAppointment).toHaveBeenCalledWith({
      where: { id: "appointment-1", tenantId: "tenant-1", status: "CONFIRMED", scheduledAt: { equals: new Date(at), gt: expect.any(Date) } },
      select: { id: true },
    });

    await processBusinessWhatsAppAlert(reminder);
    expect(mocks.notify).toHaveBeenCalledWith(reminder);
  });
});
