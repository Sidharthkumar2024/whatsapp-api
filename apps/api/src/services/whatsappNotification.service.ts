import {
  Prisma,
  TemplateStatus,
  WhatsAppNotificationDeliveryStatus,
  WhatsAppNotificationEventType,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { normalizeRecipientNumbers } from "./broadcastRecipients.service";
import {
  isWalletBillingEnabled,
  releasePaidNotification,
  reservePaidNotification,
  resolvePaidNotificationCostCredits,
} from "./billing.service";
import { getPlatformWhatsAppNotificationConfig, getWebUrl } from "./platformSettings.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { sendWhatsAppTemplate } from "./whatsapp.service";
import { bodyOnlyTemplateHeaderError } from "./whatsappTemplate.service";
import { conversationViewers } from "./conversationAccess";
import { getOwnNumberAlertSetup, resolveOwnNumberAlert, sendOwnNumberAlert } from "./ownNumberAlerts.service";
import { maskPhoneLabel } from "../middleware/privacy";

type EventKey = keyof Awaited<ReturnType<typeof getPlatformWhatsAppNotificationConfig>>["templateIds"];

const BUSINESS_PREFERENCE_FIELD = {
  NEW_CUSTOMER: "newCustomer",
  APPOINTMENT_BOOKED: "appointmentBooked",
  APPOINTMENT_REMINDER: "appointmentReminder",
  SHOPIFY_ORDER: "shopifyOrder",
  WOOCOMMERCE_ORDER: "wooCommerceOrder",
  SHIPROCKET_SHIPMENT: "shiprocketShipment",
} as const;

export type BusinessNotificationEvent = keyof typeof BUSINESS_PREFERENCE_FIELD;

export function isBusinessWhatsAppAlertTemplate(template: {
  category: string;
  templateType: string | null;
  headerType: string | null;
  buttons: Prisma.JsonValue | null;
  offer: Prisma.JsonValue | null;
  bodyText: string;
}): boolean {
  if (template.category !== "UTILITY" || (template.templateType && template.templateType !== "CUSTOM")) return false;
  if (template.headerType && template.headerType !== "NONE") return false;
  if (template.buttons && (!Array.isArray(template.buttons) || template.buttons.length > 0)) return false;
  if (template.offer) return false;
  const positions = new Set(Array.from(template.bodyText.matchAll(/\{\{([^{}]+)\}\}/g), (match) => match[1]));
  return positions.size === 3 && ["1", "2", "3"].every((position) => positions.has(position));
}

const PREFERENCE_FIELD = {
  LOGIN_ALERT: "loginAlerts",
  INBOUND_REPLY: "inboundReplies",
  REPORT_READY: "reportReady",
  ...BUSINESS_PREFERENCE_FIELD,
} as const satisfies Record<EventKey, keyof Prisma.WhatsAppNotificationPreferenceWhereInput>;

const BUSINESS_NOTIFICATION_PATH: Record<BusinessNotificationEvent, string> = {
  NEW_CUSTOMER: "/contacts",
  APPOINTMENT_BOOKED: "/appointments",
  APPOINTMENT_REMINDER: "/appointments",
  SHOPIFY_ORDER: "/integrations",
  WOOCOMMERCE_ORDER: "/integrations",
  SHIPROCKET_SHIPMENT: "/integrations",
};

function activeBusinessRecipient(tenantId: string): Prisma.WhatsAppNotificationPreferenceWhereInput {
  return {
    tenantId,
    user: { tenantId, role: "BUSINESS_ADMIN", status: "ACTIVE" },
    tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
  };
}

export async function businessNotificationRecipientIds(tenantId: string, eventType: BusinessNotificationEvent) {
  const rows = await prisma.whatsAppNotificationPreference.findMany({
    where: {
      ...activeBusinessRecipient(tenantId),
      [BUSINESS_PREFERENCE_FIELD[eventType]]: true,
      phoneNumber: { not: "" },
    },
    select: { userId: true },
  });
  return rows.map(({ userId }) => userId);
}

export function normalizeNotificationPhone(value: string): string {
  const numbers = normalizeRecipientNumbers([value]);
  if (numbers.length !== 1) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Enter one valid WhatsApp number with country code.",
    );
  }
  return `+${numbers[0].replace(/^\+/, "")}`;
}

function variableCount(bodyText: string): number {
  let max = 0;
  for (const match of bodyText.matchAll(/\{\{(\d+)\}\}/g)) {
    max = Math.max(max, Number(match[1]));
  }
  return max;
}

function truncate(value: string, max: number): string {
  const singleLine = value.replace(/\s+/g, " ").trim();
  return singleLine.length > max ? `${singleLine.slice(0, max - 1)}…` : singleLine;
}

export async function getWhatsAppNotificationSettings(userId: string, tenantId: string) {
  const [preference, costCredits, platform, ownNumber] = await Promise.all([
    prisma.whatsAppNotificationPreference.findFirst({ where: { userId, tenantId } }),
    resolvePaidNotificationCostCredits(),
    getPlatformWhatsAppNotificationConfig(),
    getOwnNumberAlertSetup(tenantId),
  ]);
  return {
    ownNumber,
    preference: preference ? { ...preference, phoneNumber: preference.phoneNumber.replace(/^\++/, "+") } : {
      phoneNumber: "",
      loginAlerts: false,
      inboundReplies: false,
      reportReady: false,
      newCustomer: false,
      appointmentBooked: false,
      appointmentReminder: false,
      shopifyOrder: false,
      wooCommerceOrder: false,
      shiprocketShipment: false,
    },
    costCredits,
    platformAvailable: Boolean(
      isWalletBillingEnabled() && platform.enabled && platform.phoneNumberId && platform.accessToken,
    ),
    templateAvailability: Object.fromEntries(
      Object.entries(platform.templateIds).map(([key, value]) => [key, Boolean(value)]),
    ),
  };
}

export async function saveWhatsAppNotificationSettings({ userId, tenantId, phoneNumber: rawPhoneNumber, ...preferences }: {
  userId: string;
  tenantId: string;
  phoneNumber: string;
  loginAlerts: boolean;
  inboundReplies: boolean;
  reportReady: boolean;
} & Partial<Record<(typeof BUSINESS_PREFERENCE_FIELD)[BusinessNotificationEvent], boolean>>) {
  const phoneNumber = rawPhoneNumber.trim() || Object.values(preferences).some(Boolean)
    ? normalizeNotificationPhone(rawPhoneNumber)
    : "";
  if (!phoneNumber) {
    for (const field of Object.values(BUSINESS_PREFERENCE_FIELD)) preferences[field] = false;
  }
  return prisma.whatsAppNotificationPreference.upsert({
    where: { userId, tenantId },
    create: { userId, tenantId, phoneNumber, ...preferences },
    update: { phoneNumber, ...preferences },
  });
}

interface DispatchInput {
  userId: string;
  tenantId: string;
  eventType: EventKey;
  referenceId: string;
  params: string[];
}

function isDuplicate(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Without a platform sender, use the business's own number, and never stop silently. */
async function dispatchFromOwnNumber(input: DispatchInput, phoneNumber: string) {
  const identity = { userId: input.userId, tenantId: input.tenantId, eventType: input.eventType as WhatsAppNotificationEventType };
  const alert = await resolveOwnNumberAlert(input.tenantId, input.eventType);
  if (!alert.ready) {
    // One line per alert and day is enough to explain it. A busy inbox must not fill the history.
    await prisma.whatsAppNotificationDelivery.create({
      data: {
        ...identity,
        referenceId: `not-sent:${new Date().toISOString().slice(0, 10)}:${alert.reason}`,
        status: WhatsAppNotificationDeliveryStatus.SKIPPED,
        failureReason: alert.reason,
      },
    }).catch((error) => { if (!isDuplicate(error)) throw error; });
    return { outcome: "setup_needed" as const };
  }

  let delivery;
  try {
    delivery = await prisma.whatsAppNotificationDelivery.create({
      data: { ...identity, referenceId: input.referenceId, status: WhatsAppNotificationDeliveryStatus.SENDING },
    });
  } catch (error) {
    if (isDuplicate(error)) return { outcome: "duplicate" as const };
    throw error;
  }
  let metaMessageId: string;
  try {
    metaMessageId = await sendOwnNumberAlert({
      tenantId: input.tenantId, userId: input.userId, phoneNumber, templateName: alert.template.name, params: input.params,
    });
  } catch (error) {
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: WhatsAppNotificationDeliveryStatus.FAILED,
        failureReason: truncate(error instanceof Error ? error.message : "Notification failed", 500),
      },
    }).catch(() => undefined);
    throw error;
  }
  await prisma.whatsAppNotificationDelivery.update({
    where: { id: delivery.id },
    data: { status: WhatsAppNotificationDeliveryStatus.SENT, metaMessageId, sentAt: new Date() },
  });
  return { outcome: "sent" as const, metaMessageId };
}

async function dispatch(input: DispatchInput) {
  const businessEvent = input.eventType in BUSINESS_PREFERENCE_FIELD;
  const [preference, platform] = await Promise.all([
    prisma.whatsAppNotificationPreference.findFirst({
      where: {
        userId: input.userId,
        tenantId: input.tenantId,
        ...(businessEvent ? activeBusinessRecipient(input.tenantId) : {}),
      },
    }),
    getPlatformWhatsAppNotificationConfig(),
  ]);
  if (!preference?.[PREFERENCE_FIELD[input.eventType]] || !preference.phoneNumber) {
    return { outcome: "disabled" as const };
  }
  const templateId = platform.templateIds[input.eventType];
  if (!isWalletBillingEnabled() || !platform.enabled || !platform.phoneNumberId || !platform.accessToken || !templateId) {
    return dispatchFromOwnNumber(input, preference.phoneNumber);
  }

  let delivery;
  try {
    delivery = await prisma.whatsAppNotificationDelivery.create({
      data: {
        userId: input.userId,
        tenantId: input.tenantId,
        eventType: input.eventType as WhatsAppNotificationEventType,
        referenceId: input.referenceId,
      },
    });
  } catch (error) {
    if (isDuplicate(error)) return { outcome: "duplicate" as const };
    throw error;
  }

  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, status: TemplateStatus.APPROVED },
    select: {
      name: true, language: true, bodyText: true, headerType: true,
      category: true, templateType: true, buttons: true, offer: true,
    },
  });
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template?.headerType);
  const unsupportedBusinessTemplate = businessEvent && template && !isBusinessWhatsAppAlertTemplate(template);
  if (!template || unsupportedHeader || unsupportedBusinessTemplate) {
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: WhatsAppNotificationDeliveryStatus.FAILED,
        failureReason: unsupportedHeader ?? (unsupportedBusinessTemplate
          ? "The configured alert template must use three numbered body variables with no header, buttons or offer."
          : "Configured template is not approved."),
      },
    });
    return { outcome: "template_unavailable" as const };
  }
  const expectedVariables = variableCount(template.bodyText);
  if (expectedVariables !== input.params.length) {
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: WhatsAppNotificationDeliveryStatus.FAILED,
        failureReason: `Template variable mismatch: expected ${input.params.length}, configured ${expectedVariables}.`,
      },
    });
    return { outcome: "template_mismatch" as const };
  }

  let metaAccepted = false;
  let metaMessageId: string | null = null;
  try {
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: { status: WhatsAppNotificationDeliveryStatus.SENDING },
    });
    await assertCanSend(input.tenantId, { phoneNumberId: platform.phoneNumberId });
    await reservePaidNotification(input.tenantId, delivery.id, {
      actorUserId: input.userId,
      reason: `Paid WhatsApp notification reservation: ${input.eventType}`,
    });
    metaMessageId = await sendWhatsAppTemplate({
      phoneNumberId: platform.phoneNumberId,
      accessToken: platform.accessToken,
      to: preference.phoneNumber.replace(/^\++/, ""),
      templateName: template.name,
      languageCode: template.language || "en_US",
      bodyParams: input.params,
    });
    metaAccepted = true;
    await recordSend(input.tenantId, { phoneNumberId: platform.phoneNumberId });
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: WhatsAppNotificationDeliveryStatus.SENT,
        metaMessageId,
        sentAt: new Date(),
        failureReason: null,
      },
    });
    return { outcome: "sent" as const, metaMessageId };
  } catch (error) {
    if (!metaAccepted) {
      await releasePaidNotification(
        input.tenantId,
        delivery.id,
        "Paid WhatsApp notification credit returned: Meta did not accept the send",
      );
    }
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: {
        status: metaAccepted
          ? WhatsAppNotificationDeliveryStatus.SENT
          : WhatsAppNotificationDeliveryStatus.FAILED,
        metaMessageId,
        sentAt: metaAccepted ? new Date() : null,
        failureReason: truncate(error instanceof Error ? error.message : "Notification failed", 500),
      },
    }).catch(() => undefined);
    throw error;
  }
}

export async function notifyTenantBusinessEvent(input: {
  tenantId: string;
  eventType: BusinessNotificationEvent;
  referenceId: string;
  details: string;
  recipientIds: string[];
}) {
  const preferences = await prisma.whatsAppNotificationPreference.findMany({
    where: {
      ...activeBusinessRecipient(input.tenantId),
      [BUSINESS_PREFERENCE_FIELD[input.eventType]]: true,
      phoneNumber: { not: "" },
      userId: { in: input.recipientIds },
    },
    select: { user: { select: { id: true, name: true } } },
  });
  if (preferences.length === 0) return;
  const link = `${await getWebUrl()}${BUSINESS_NOTIFICATION_PATH[input.eventType]}`;
  const results = await Promise.allSettled(preferences.map(({ user }) => dispatch({
    userId: user.id,
    tenantId: input.tenantId,
    eventType: input.eventType,
    referenceId: input.referenceId,
    params: [truncate(user.name, 120) || "Team", truncate(input.details, 200), link],
  })));
  if (results.some((result) => result.status === "rejected")) {
    throw new Error("One or more business WhatsApp notifications could not be processed.");
  }
}

export async function notifyLogin(input: {
  userId: string;
  tenantId: string;
  referenceId: string;
  name: string;
  at: Date;
  ipAddress: string;
}) {
  return dispatch({
    userId: input.userId,
    tenantId: input.tenantId,
    eventType: "LOGIN_ALERT",
    referenceId: input.referenceId,
    params: [input.name, input.at.toISOString(), input.ipAddress],
  });
}

export async function notifyTenantInboundReply(input: {
  tenantId: string;
  conversationId: string;
  messageId: string;
  contactName: string;
  content: string;
}) {
  const viewers = await conversationViewers(input.tenantId, input.conversationId);
  if (viewers.length === 0) return;
  const maskedUserIds = new Set(viewers.filter((viewer) => viewer.maskPhone).map(({ id }) => id));
  const preferences = await prisma.whatsAppNotificationPreference.findMany({
    where: { tenantId: input.tenantId, userId: { in: viewers.map(({ id }) => id) }, inboundReplies: true },
    include: { user: { select: { id: true, name: true, status: true } } },
  });
  const webUrl = await getWebUrl();
  await Promise.allSettled(
    preferences
      .filter((row) => row.user.status === "ACTIVE")
      .map((row) => dispatch({
        userId: row.user.id,
        tenantId: input.tenantId,
        eventType: "INBOUND_REPLY",
        referenceId: input.messageId,
        params: [row.user.name, maskedUserIds.has(row.user.id) ? maskPhoneLabel(input.contactName) : input.contactName, truncate(input.content, 240), `${webUrl}/inbox`],
      })),
  );
}

export async function notifyTenantReportReady(input: {
  tenantId: string;
  scheduleId: string;
  frequency: string;
  format: string;
  runId: string;
}) {
  const preferences = await prisma.whatsAppNotificationPreference.findMany({
    where: { tenantId: input.tenantId, reportReady: true },
    include: { user: { select: { id: true, name: true, status: true } } },
  });
  const webUrl = await getWebUrl();
  await Promise.allSettled(
    preferences
      .filter((row) => row.user.status === "ACTIVE")
      .map((row) => dispatch({
        userId: row.user.id,
        tenantId: input.tenantId,
        eventType: "REPORT_READY",
        referenceId: `${input.scheduleId}:${input.runId}`,
        params: [row.user.name, input.frequency, input.format, `${webUrl}/analytics`],
      })),
  );
}

export async function listWhatsAppNotificationDeliveries(userId: string, tenantId: string) {
  return prisma.whatsAppNotificationDelivery.findMany({
    where: { userId, tenantId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      eventType: true,
      status: true,
      failureReason: true,
      sentAt: true,
      createdAt: true,
    },
  });
}
