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
  resolveOwn: vi.fn(),
  sendOwn: vi.fn(),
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

vi.mock("./ownNumberAlerts.service", () => ({
  resolveOwnNumberAlert: mocks.resolveOwn,
  sendOwnNumberAlert: mocks.sendOwn,
  getOwnNumberAlertSetup: vi.fn(),
}));

vi.mock("./conversationAccess", () => ({ conversationViewers: mocks.conversationViewers }));

import { Prisma } from "@nexaflow/db";
import { businessNotificationRecipientIds, normalizeNotificationPhone, notifyLogin, notifyTenantBusinessEvent, notifyTenantInboundReply } from "./whatsappNotification.service";

const loginEvent = {
  userId: "user_1",
  tenantId: "tenant_1",
  referenceId: "login_1",
  name: "Ishita",
  at: new Date("2026-08-12T10:00:00.000Z"),
  ipAddress: "203.0.113.10",
};

it.each(["+1 202 555 0142", "1 (202) 555-0142", "++12025550142"])("stores one leading plus for %s", (value) => {
  expect(normalizeNotificationPhone(value)).toBe("+12025550142");
});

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
    category: "UTILITY",
    templateType: "CUSTOM",
    headerType: "NONE",
    offer: null,
    buttons: [],
  });
  mocks.sendTemplate.mockResolvedValue("wamid.notification.1");
  mocks.resolveOwn.mockResolvedValue({ ready: false, reason: "Not sent: connect your WhatsApp number first." });
  mocks.sendOwn.mockResolvedValue("wamid.own.1");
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

describe("business notifications", () => {
  const event = {
    tenantId: "tenant_1",
    eventType: "SHOPIFY_ORDER" as const,
    referenceId: "store-1:42",
    details: "Shopify order #42",
    recipientIds: ["user_1"],
  };
  const admin = { tenantId: "tenant_1", role: "BUSINESS_ADMIN", status: "ACTIVE" };

  it("only selects active business admins in the workspace who opted in", async () => {
    mocks.preferenceFindMany.mockResolvedValue([{ userId: "user_1" }]);
    await expect(businessNotificationRecipientIds(event.tenantId, event.eventType)).resolves.toEqual(event.recipientIds);
    expect(mocks.preferenceFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: event.tenantId, user: admin, shopifyOrder: true }),
    }));
  });

  it("rechecks current permission and opt-in before sending using the platform sender", async () => {
    mocks.preferenceFindMany.mockResolvedValue([{ user: { id: "user_1", name: "Ishita" } }]);
    mocks.preferenceFindFirst.mockResolvedValueOnce(null).mockResolvedValue({ shopifyOrder: true, phoneNumber: "+919876543210" });
    mocks.getPlatformConfig.mockResolvedValue({ enabled: true, phoneNumberId: "platform_phone", accessToken: "test-token", templateIds: { SHOPIFY_ORDER: "template_1" } });
    await notifyTenantBusinessEvent(event);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();

    await notifyTenantBusinessEvent(event);
    expect(mocks.preferenceFindMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ user: admin, userId: { in: event.recipientIds } }),
    }));
    expect(mocks.preferenceFindFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ user: admin, userId: "user_1" }),
    }));
    expect(mocks.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({
      phoneNumberId: "platform_phone", to: "919876543210", bodyParams: ["Ishita", "Shopify order #42", "https://app.example.test/integrations"],
    }));
    expect(mocks.deliveryCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: event.tenantId, eventType: event.eventType, referenceId: event.referenceId }),
    }));
  });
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

  it("sends to digits only even for a legacy number saved with a double plus", async () => {
    mocks.preferenceFindFirst.mockResolvedValue({ loginAlerts: true, phoneNumber: "++919876543210" });
    await expect(notifyLogin(loginEvent)).resolves.toMatchObject({ outcome: "sent" });
    expect(mocks.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({ to: "919876543210" }));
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

  it("records why an alert was not sent instead of stopping silently", async () => {
    mocks.billingEnabled.mockReturnValue(false);

    await expect(notifyLogin(loginEvent)).resolves.toEqual({ outcome: "setup_needed" });
    expect(mocks.deliveryCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant_1", userId: "user_1", status: "SKIPPED", failureReason: "Not sent: connect your WhatsApp number first.",
      referenceId: expect.stringMatching(/^not-sent:\d{4}-\d{2}-\d{2}:/),
    }) });
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(mocks.sendOwn).not.toHaveBeenCalled();
    expect(mocks.reservePaidNotification).not.toHaveBeenCalled();
  });

  it("sends from the business's own number when the platform sender is off, without a platform charge", async () => {
    mocks.getPlatformConfig.mockResolvedValue({ enabled: false, phoneNumberId: null, accessToken: null, templateIds: {} });
    mocks.resolveOwn.mockResolvedValue({ ready: true, template: { id: "t1", name: "account_alert_sign_in" } });

    await expect(notifyLogin(loginEvent)).resolves.toEqual({ outcome: "sent", metaMessageId: "wamid.own.1" });
    expect(mocks.sendOwn).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant_1", templateName: "account_alert_sign_in" }));
    expect(mocks.deliveryUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "SENT", metaMessageId: "wamid.own.1" }),
    }));
    expect(mocks.reservePaidNotification).not.toHaveBeenCalled();
  });

  it("keeps the reason when the own-number send fails", async () => {
    mocks.billingEnabled.mockReturnValue(false);
    mocks.resolveOwn.mockResolvedValue({ ready: true, template: { id: "t1", name: "account_alert_sign_in" } });
    mocks.sendOwn.mockRejectedValue(new Error("Payment method missing"));

    await expect(notifyLogin(loginEvent)).rejects.toThrow("Payment method missing");
    expect(mocks.deliveryUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { status: "FAILED", failureReason: "Payment method missing" },
    }));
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
