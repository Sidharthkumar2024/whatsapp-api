import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  preferenceFindFirst: vi.fn(),
  preferenceFindMany: vi.fn(),
  conversationViewers: vi.fn(),
  deliveryCreate: vi.fn(),
  deliveryUpdate: vi.fn(),
  templateFindFirst: vi.fn(),
  getPlatformConfig: vi.fn(),
  billingEnabled: vi.fn(),
  reservePaidNotification: vi.fn(),
  releasePaidNotification: vi.fn(),
  assertCanSend: vi.fn(),
  recordSend: vi.fn(),
  sendTemplate: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      whatsAppNotificationPreference: {
        findFirst: mocks.preferenceFindFirst,
        findMany: mocks.preferenceFindMany,
      },
      whatsAppNotificationDelivery: {
        create: mocks.deliveryCreate,
        update: mocks.deliveryUpdate,
      },
      whatsAppTemplate: { findFirst: mocks.templateFindFirst },
    },
  };
});

vi.mock("./broadcastRecipients.service", () => ({
  normalizeRecipientNumbers: (values: string[]) =>
    values.map((value) => value.replace(/\D/g, "")).filter(Boolean),
}));

vi.mock("./platformSettings.service", () => ({
  getPlatformWhatsAppNotificationConfig: mocks.getPlatformConfig,
  getWebUrl: vi.fn(() => "https://app.example.test"),
}));

vi.mock("./billing.service", () => ({
  isWalletBillingEnabled: mocks.billingEnabled,
  reservePaidNotification: mocks.reservePaidNotification,
  releasePaidNotification: mocks.releasePaidNotification,
  resolvePaidNotificationCostCredits: vi.fn(() => 1),
}));

vi.mock("./sendThrottle.service", () => ({
  assertCanSend: mocks.assertCanSend,
  recordSend: mocks.recordSend,
}));

vi.mock("./whatsapp.service", () => ({
  sendWhatsAppTemplate: mocks.sendTemplate,
}));

vi.mock("./conversationAccess", () => ({ conversationViewers: mocks.conversationViewers }));

import { Prisma } from "@nexaflow/db";
import { notifyLogin, notifyTenantInboundReply } from "./whatsappNotification.service";

const loginEvent = {
  userId: "user_1",
  tenantId: "tenant_1",
  referenceId: "login_1",
  name: "Ishita",
  at: new Date("2026-08-12T10:00:00.000Z"),
  ipAddress: "203.0.113.10",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.preferenceFindFirst.mockResolvedValue({
    loginAlerts: true,
    phoneNumber: "+919876543210",
  });
  mocks.getPlatformConfig.mockResolvedValue({
    enabled: true,
    phoneNumberId: "phone_1",
    accessToken: "token",
    templateIds: {
      LOGIN_ALERT: "template_1",
      INBOUND_REPLY: null,
      REPORT_READY: null,
    },
  });
  mocks.billingEnabled.mockReturnValue(true);
  mocks.deliveryCreate.mockResolvedValue({ id: "delivery_1" });
  mocks.deliveryUpdate.mockResolvedValue({ id: "delivery_1" });
  mocks.templateFindFirst.mockResolvedValue({
    name: "login_alert",
    language: "en_US",
    bodyText: "Hi {{1}}, login at {{2}} from {{3}}.",
  });
  mocks.sendTemplate.mockResolvedValue("wamid.notification.1");
});

it("looks up inbound-reply preferences only for people who can read the conversation", async () => {
  mocks.conversationViewers.mockResolvedValue([{ id: "owner", maskPhone: false }, { id: "assigned-agent", maskPhone: true }]);
  mocks.preferenceFindMany.mockResolvedValue([]);
  await notifyTenantInboundReply({
    tenantId: "tenant_1",
    conversationId: "conversation_1",
    messageId: "message_1",
    contactName: "Asha",
    content: "Private reply",
  });
  expect(mocks.conversationViewers).toHaveBeenCalledWith("tenant_1", "conversation_1");
  expect(mocks.preferenceFindMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { tenantId: "tenant_1", userId: { in: ["owner", "assigned-agent"] }, inboundReplies: true },
  }));
});

describe("paid WhatsApp notifications", () => {
  it("reserves exactly once before Meta and leaves the reservation charged after acceptance", async () => {
    const result = await notifyLogin(loginEvent);

    expect(result).toEqual({ outcome: "sent", metaMessageId: "wamid.notification.1" });
    expect(mocks.sendTemplate).toHaveBeenCalledTimes(1);
    expect(mocks.reservePaidNotification).toHaveBeenCalledTimes(1);
    expect(mocks.reservePaidNotification).toHaveBeenCalledWith(
      "tenant_1",
      "delivery_1",
      expect.objectContaining({ actorUserId: "user_1" }),
    );
    expect(mocks.reservePaidNotification.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.sendTemplate.mock.invocationCallOrder[0],
    );
    expect(mocks.releasePaidNotification).not.toHaveBeenCalled();
  });

  it("does not send or debit when the user disabled the event", async () => {
    mocks.preferenceFindFirst.mockResolvedValue({
      loginAlerts: false,
      phoneNumber: "+919876543210",
    });

    await expect(notifyLogin(loginEvent)).resolves.toEqual({ outcome: "disabled" });
    expect(mocks.deliveryCreate).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.reservePaidNotification).not.toHaveBeenCalled();
  });

  it("does not provide a free notification when wallet billing is off", async () => {
    mocks.billingEnabled.mockReturnValue(false);

    await expect(notifyLogin(loginEvent)).resolves.toEqual({ outcome: "billing_unavailable" });
    expect(mocks.deliveryCreate).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.reservePaidNotification).not.toHaveBeenCalled();
  });

  it("collapses a replay of the same user/event/reference before Meta send", async () => {
    mocks.deliveryCreate.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "test",
      }),
    );

    await expect(notifyLogin(loginEvent)).resolves.toEqual({ outcome: "duplicate" });
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.reservePaidNotification).not.toHaveBeenCalled();
  });

  it("returns the exact reservation when Meta rejects the send", async () => {
    mocks.sendTemplate.mockRejectedValue(new Error("Meta rejected template"));

    await expect(notifyLogin(loginEvent)).rejects.toThrow("Meta rejected template");
    expect(mocks.reservePaidNotification).toHaveBeenCalledTimes(1);
    expect(mocks.releasePaidNotification).toHaveBeenCalledWith(
      "tenant_1",
      "delivery_1",
      expect.stringContaining("Meta did not accept"),
    );
    expect(mocks.deliveryUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });

  it("rejects a misconfigured template without sending or charging", async () => {
    mocks.templateFindFirst.mockResolvedValue({
      name: "wrong_login_alert",
      language: "en_US",
      bodyText: "Hi {{1}} and {{2}} only",
    });

    await expect(notifyLogin(loginEvent)).resolves.toEqual({ outcome: "template_mismatch" });
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.reservePaidNotification).not.toHaveBeenCalled();
  });
});
