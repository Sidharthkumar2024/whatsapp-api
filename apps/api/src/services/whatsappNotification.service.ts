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
import { maskPhoneLabel } from "../middleware/privacy";

type EventKey = keyof Awaited<ReturnType<typeof getPlatformWhatsAppNotificationConfig>>["templateIds"];

const PREFERENCE_FIELD: Record<EventKey, "loginAlerts" | "inboundReplies" | "reportReady"> = {
  LOGIN_ALERT: "loginAlerts",
  INBOUND_REPLY: "inboundReplies",
  REPORT_READY: "reportReady",
};

export function normalizeNotificationPhone(value: string): string {
  const numbers = normalizeRecipientNumbers([value]);
  if (numbers.length !== 1) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Enter one valid WhatsApp number with country code.",
    );
  }
  return `+${numbers[0]}`;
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
  const [preference, costCredits, platform] = await Promise.all([
    prisma.whatsAppNotificationPreference.findFirst({ where: { userId, tenantId } }),
    resolvePaidNotificationCostCredits(),
    getPlatformWhatsAppNotificationConfig(),
  ]);
  return {
    preference: preference ?? {
      phoneNumber: "",
      loginAlerts: false,
      inboundReplies: false,
      reportReady: false,
    },
    costCredits,
    platformAvailable: Boolean(
      platform.enabled && platform.phoneNumberId && platform.accessToken,
    ),
    templateAvailability: Object.fromEntries(
      Object.entries(platform.templateIds).map(([key, value]) => [key, Boolean(value)]),
    ),
  };
}

export async function saveWhatsAppNotificationSettings(input: {
  userId: string;
  tenantId: string;
  phoneNumber: string;
  loginAlerts: boolean;
  inboundReplies: boolean;
  reportReady: boolean;
}) {
  const enabled = input.loginAlerts || input.inboundReplies || input.reportReady;
  const phoneNumber = enabled
    ? normalizeNotificationPhone(input.phoneNumber)
    : input.phoneNumber.trim()
      ? normalizeNotificationPhone(input.phoneNumber)
      : "";
  return prisma.whatsAppNotificationPreference.upsert({
    where: { userId: input.userId },
    create: { ...input, phoneNumber },
    update: {
      tenantId: input.tenantId,
      phoneNumber,
      loginAlerts: input.loginAlerts,
      inboundReplies: input.inboundReplies,
      reportReady: input.reportReady,
    },
  });
}

async function dispatch(input: {
  userId: string;
  tenantId: string;
  eventType: EventKey;
  referenceId: string;
  params: string[];
}) {
  const [preference, platform] = await Promise.all([
    prisma.whatsAppNotificationPreference.findFirst({
      where: { userId: input.userId, tenantId: input.tenantId },
    }),
    getPlatformWhatsAppNotificationConfig(),
  ]);
  if (!preference?.[PREFERENCE_FIELD[input.eventType]] || !preference.phoneNumber) {
    return { outcome: "disabled" as const };
  }
  if (!isWalletBillingEnabled()) {
    return { outcome: "billing_unavailable" as const };
  }
  const templateId = platform.templateIds[input.eventType];
  if (!platform.enabled || !platform.phoneNumberId || !platform.accessToken || !templateId) {
    return { outcome: "platform_unavailable" as const };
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
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { outcome: "duplicate" as const };
    }
    throw error;
  }

  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, status: TemplateStatus.APPROVED },
    select: { name: true, language: true, bodyText: true, headerType: true },
  });
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template?.headerType);
  if (!template || unsupportedHeader) {
    await prisma.whatsAppNotificationDelivery.update({
      where: { id: delivery.id },
      data: { status: WhatsAppNotificationDeliveryStatus.FAILED, failureReason: unsupportedHeader ?? "Configured template is not approved." },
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
      to: preference.phoneNumber.replace(/^\+/, ""),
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
