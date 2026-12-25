import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import { MessageDirection, MessageStatus } from "@nexaflow/shared";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// auth.service reads JWT secrets at import time; do not depend on another test file setting them.
vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-only-jwt-secret";
  process.env.JWT_REFRESH_SECRET ??= "test-only-jwt-refresh-secret";
});
import { webhookRouter } from "./whatsapp.routes";

const secret = "fixture-whatsapp-app-secret";
const mocks = vi.hoisted(() => ({
  findMessage: vi.fn(),
  findTenant: vi.fn(),
  findNotification: vi.fn(),
  updateNotification: vi.fn(),
  transaction: vi.fn(),
  updateMessage: vi.fn(),
  updateCampaign: vi.fn(),
  emit: vi.fn(),
  compensate: vi.fn(),
  releaseNotification: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    message: { findUnique: mocks.findMessage },
    tenant: { findUnique: mocks.findTenant },
    whatsAppNotificationDelivery: { findUnique: mocks.findNotification, update: mocks.updateNotification },
    $transaction: mocks.transaction,
  },
}));
vi.mock("../services/platformSettings.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/platformSettings.service")>(),
  getMetaAppCredentials: async () => ({ appSecret: secret }),
  getPlatformReviewRequestConfig: async () => ({ wabaId: "platform-waba", phoneNumberId: "platform-phone" }),
}));
vi.mock("../lib/realtime", () => ({ emitToConversation: mocks.emit }));
vi.mock("../services/billing.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/billing.service")>(),
  compensateFailedMessage: mocks.compensate,
  releasePaidNotification: mocks.releaseNotification,
}));

let server: Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buffer) => Object.assign(req, { rawBody: buffer }) }));
  app.use("/webhooks/whatsapp", webhookRouter);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("WhatsApp webhook fixture did not start.");
  url = `http://127.0.0.1:${address.port}/webhooks/whatsapp`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.updateMessage.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation((work) => work({
    message: { updateMany: mocks.updateMessage },
    campaign: { update: mocks.updateCampaign },
  }));
});

const eventAt = new Date("2026-11-10T12:00:00Z");
const defaultSender = { wabaId: "waba-a", phoneNumberId: "phone-a" };
const conversation = {
  id: "conversation-a",
  tenantId: "tenant-a",
  contactId: "contact-a",
  tenant: { wabaId: "waba-a", wabaPhoneNumber: "phone-a" },
  wabaNumber: null,
};
const message = {
  id: "message-a",
  status: MessageStatus.SENT,
  campaignId: null,
  deliveredAt: null,
  readAt: null,
  campaign: null,
  conversation,
};

function postReceipt(
  status: "sent" | "delivered" | "read" | "failed",
  sender = defaultSender,
  validSignature = true,
) {
  const body = JSON.stringify({ entry: [{ id: sender.wabaId, changes: [{
    field: "messages",
    value: {
      metadata: { phone_number_id: sender.phoneNumberId },
      statuses: [{ id: "wamid.a", status, timestamp: String(eventAt.getTime() / 1000), recipient_id: "12025550101" }],
    },
  }] }] });
  const signature = createHmac("sha256", validSignature ? secret : "other-secret").update(body).digest("hex");
  return fetch(url, { method: "POST", headers: {
    "content-type": "application/json",
    "x-hub-signature-256": `sha256=${signature}`,
  }, body });
}

describe("WhatsApp delivery receipt webhook", () => {
  it("persists delivery before acknowledging it and emits only to the owning conversation", async () => {
    mocks.findMessage.mockResolvedValue(message);
    const result = await postReceipt("delivered");
    expect(result.status).toBe(200);
    expect(await result.text()).toBe("EVENT_RECEIVED");
    expect(mocks.findMessage).toHaveBeenCalledWith(expect.objectContaining({
      where: { metaMessageId: "wamid.a", direction: MessageDirection.OUTBOUND },
    }));
    expect(mocks.updateMessage).toHaveBeenCalledWith({
      where: { id: "message-a", status: MessageStatus.SENT },
      data: { status: MessageStatus.DELIVERED, deliveredAt: eventAt, readAt: undefined, failureReason: undefined },
    });
    expect(mocks.emit).toHaveBeenCalledWith("tenant-a", "conversation-a", "message:status", {
      conversationId: "conversation-a", messageId: "message-a", status: MessageStatus.DELIVERED,
    });
  });

  it("retries a higher receipt that loses the compare-and-swap without counting delivery twice", async () => {
    const campaignMessage = { ...message, campaignId: "campaign-a", campaign: { tenantId: "tenant-a", type: "BROADCAST" } };
    mocks.findMessage
      .mockResolvedValueOnce(campaignMessage)
      .mockResolvedValueOnce({ ...campaignMessage, status: MessageStatus.DELIVERED, deliveredAt: eventAt })
      .mockResolvedValue({ ...campaignMessage, status: MessageStatus.READ, deliveredAt: eventAt, readAt: eventAt });
    mocks.updateMessage.mockResolvedValueOnce({ count: 0 });

    expect((await postReceipt("read")).status).toBe(200);
    expect((await postReceipt("delivered")).status).toBe(200);
    expect(mocks.updateMessage).toHaveBeenCalledTimes(2);
    expect(mocks.updateMessage).toHaveBeenLastCalledWith({
      where: { id: "message-a", status: MessageStatus.DELIVERED },
      data: { status: MessageStatus.READ, deliveredAt: undefined, readAt: eventAt, failureReason: undefined },
    });
    expect(mocks.updateCampaign).toHaveBeenCalledTimes(1);
    expect(mocks.updateCampaign).toHaveBeenCalledWith({
      where: { id: "campaign-a" }, data: { readCount: { increment: 1 } },
    });
    expect(mocks.emit).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid signature and acknowledges foreign senders and missing messages without mutation", async () => {
    mocks.findMessage.mockResolvedValue(message);
    expect((await postReceipt("read", defaultSender, false)).status).toBe(403);
    expect(mocks.findMessage).not.toHaveBeenCalled();
    expect((await postReceipt("read", { ...defaultSender, wabaId: "foreign-waba" })).status).toBe(200);
    expect((await postReceipt("read", { ...defaultSender, phoneNumberId: "foreign-phone" })).status).toBe(200);
    mocks.findMessage.mockResolvedValue(null);
    expect((await postReceipt("read")).status).toBe(200);
    expect(mocks.updateMessage).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it("requests a webhook retry if the receipt cannot be saved", async () => {
    mocks.findMessage.mockResolvedValue(message);
    mocks.transaction.mockRejectedValueOnce(new Error("fixture write failure"));
    expect((await postReceipt("delivered")).status).toBe(503);
    expect(mocks.emit).not.toHaveBeenCalled();
    expect((await postReceipt("delivered")).status).toBe(200);
    expect(mocks.emit).toHaveBeenCalledTimes(1);
  });

  it("records failure once and preserves idempotent refund reconciliation", async () => {
    mocks.findMessage.mockResolvedValueOnce(message).mockResolvedValue({ ...message, status: MessageStatus.FAILED });
    expect((await postReceipt("failed")).status).toBe(200);
    expect((await postReceipt("failed")).status).toBe(200);
    expect(mocks.updateMessage).toHaveBeenCalledTimes(1);
    expect(mocks.updateMessage).toHaveBeenCalledWith({
      where: { id: "message-a", status: MessageStatus.SENT },
      data: { status: MessageStatus.FAILED, failureReason: "Failed by Meta delivery status", deliveredAt: undefined, readAt: undefined },
    });
    expect(mocks.emit).toHaveBeenCalledTimes(1);
    expect(mocks.compensate).toHaveBeenCalledTimes(2);
    expect(mocks.compensate).toHaveBeenCalledWith("tenant-a", "wamid.a", expect.any(Object));
  });

  it("preserves paid notification release on the configured platform sender only", async () => {
    mocks.findNotification.mockResolvedValue({ id: "notice-a", tenantId: "tenant-a" });
    expect((await postReceipt("failed")).status).toBe(200);
    expect(mocks.releaseNotification).not.toHaveBeenCalled();
    expect((await postReceipt("failed", { wabaId: "platform-waba", phoneNumberId: "platform-phone" })).status).toBe(200);
    expect(mocks.releaseNotification).toHaveBeenCalledTimes(1);
    expect(mocks.releaseNotification).toHaveBeenCalledWith("tenant-a", "notice-a", expect.any(String));
  });

  it("marks an alert failed when it left from the business's own number (ADR-160)", async () => {
    mocks.findNotification.mockResolvedValue({ id: "notice-a", tenantId: "tenant-a" });
    mocks.findTenant.mockResolvedValue({ wabaId: "someone-else", wabaPhoneNumber: "phone-a" });
    expect((await postReceipt("failed")).status).toBe(200);
    expect(mocks.updateNotification).not.toHaveBeenCalled();

    mocks.findTenant.mockResolvedValue({ wabaId: "waba-a", wabaPhoneNumber: "phone-a" });
    expect((await postReceipt("failed")).status).toBe(200);
    expect(mocks.updateNotification).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
    expect(mocks.compensate).toHaveBeenCalledWith("tenant-a", expect.any(String));
  });
});
