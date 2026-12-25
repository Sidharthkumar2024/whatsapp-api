import { TemplateStatus, prisma } from "@nexaflow/db";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { getTenantWabaConfig } from "./conversationSend.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { sendWhatsAppTemplate } from "./whatsapp.service";

/**
 * Alerts sent from the business's own WhatsApp number (ADR-160). The business
 * already pays Meta for that number, so these work without a platform sender
 * or wallet billing. Each needs one Utility template that Meta has approved.
 */
export const OWN_NUMBER_ALERT_TEMPLATES = {
  LOGIN: {
    name: "account_alert_sign_in",
    bodyText: "Hi {{1}}, your account was signed in at {{2}} from IP address {{3}}. If this was not you, change your password now.",
    samples: ["Asha", "25 Dec 2026, 2:10 pm", "203.0.113.10"],
  },
  REPLY: {
    name: "account_alert_customer_reply",
    bodyText: "Hi {{1}}, {{2}} sent your business a new message: {{3}}. Open your inbox at {{4}} to reply.",
    samples: ["Asha", "Ravi Kumar", "Is my order ready?", "https://example.com/inbox"],
  },
  REPORT: {
    name: "account_alert_report_ready",
    bodyText: "Hi {{1}}, your {{2}} report in {{3}} format is ready. Open {{4}} to download it.",
    samples: ["Asha", "weekly", "PDF", "https://example.com/analytics"],
  },
  UPDATE: {
    name: "account_alert_business_update",
    bodyText: "Hi {{1}}, there is a new update in your account: {{2}}. Open {{3}} to see the details.",
    samples: ["Asha", "Appointment booked for 4 pm", "https://example.com/appointments"],
  },
} as const;

export type OwnNumberAlertKind = keyof typeof OWN_NUMBER_ALERT_TEMPLATES;

export function ownNumberAlertKind(eventType: string): OwnNumberAlertKind {
  if (eventType === "LOGIN_ALERT") return "LOGIN";
  if (eventType === "INBOUND_REPLY") return "REPLY";
  if (eventType === "REPORT_READY") return "REPORT";
  return "UPDATE";
}

const ALERT_LANGUAGE = "en";

/** An edited copy with other variables would send the wrong words, so it does not count. */
async function findAlertTemplates(tenantId: string) {
  const rows = await prisma.whatsAppTemplate.findMany({
    where: {
      tenantId,
      language: ALERT_LANGUAGE,
      name: { in: Object.values(OWN_NUMBER_ALERT_TEMPLATES).map(({ name }) => name) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, status: true, category: true, bodyText: true, approvalReason: true },
  });
  return (kind: OwnNumberAlertKind) => {
    const expected = OWN_NUMBER_ALERT_TEMPLATES[kind];
    const matches = rows.filter((row) => row.name === expected.name && row.bodyText === expected.bodyText);
    return matches.find((row) => row.status === TemplateStatus.APPROVED) ?? matches[0] ?? null;
  };
}

export async function getOwnNumberAlertSetup(tenantId: string) {
  const [tenant, find] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true, wabaAccessToken: true, wabaId: true } }),
    findAlertTemplates(tenantId),
  ]);
  return {
    connected: Boolean(tenant?.wabaPhoneNumber && tenant.wabaAccessToken && tenant.wabaId),
    templates: (Object.keys(OWN_NUMBER_ALERT_TEMPLATES) as OwnNumberAlertKind[]).map((kind) => {
      const row = find(kind);
      const { name, bodyText, samples } = OWN_NUMBER_ALERT_TEMPLATES[kind];
      return {
        kind,
        name,
        bodyText,
        samples: [...samples],
        language: ALERT_LANGUAGE,
        id: row?.id ?? null,
        status: row?.status ?? null,
        reason: row?.approvalReason ?? null,
      };
    }),
  };
}

export type OwnNumberAlert =
  | { ready: true; template: { id: string; name: string } }
  | { ready: false; reason: string };

export async function resolveOwnNumberAlert(tenantId: string, eventType: string): Promise<OwnNumberAlert> {
  const [setup, find] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true, wabaAccessToken: true } }),
    findAlertTemplates(tenantId),
  ]);
  if (!setup?.wabaPhoneNumber || !setup.wabaAccessToken) {
    return { ready: false, reason: "Not sent: connect your WhatsApp number first." };
  }
  const template = find(ownNumberAlertKind(eventType));
  if (!template || template.status === TemplateStatus.DRAFT) {
    return { ready: false, reason: "Not sent: press \"Set up alert messages\" so Meta can approve this alert." };
  }
  if (template.status !== TemplateStatus.APPROVED) {
    return {
      ready: false,
      reason: template.status === TemplateStatus.REJECTED
        ? "Not sent: Meta rejected this alert message. Open Templates to see why."
        : "Not sent: Meta has not approved this alert message yet.",
    };
  }
  return { ready: true, template };
}

export async function sendOwnNumberAlert(input: {
  tenantId: string;
  userId: string;
  phoneNumber: string;
  templateName: string;
  params: string[];
}): Promise<string> {
  const phoneNumber = `+${input.phoneNumber.replace(/^\++/, "")}`;
  const contact = await prisma.contact.findUnique({
    where: { tenantId_phoneNumber: { tenantId: input.tenantId, phoneNumber } },
    select: { optedOut: true },
  });
  if (contact?.optedOut) throw new Error("This number has opted out of messages from your business.");

  const config = await getTenantWabaConfig(input.tenantId);
  const billing = await resolveWhatsAppMessageBilling(input.tenantId, config);
  await assertCanAffordMessage(input.tenantId, billing);
  await assertCanSend(input.tenantId, { phoneNumberId: config.phoneNumberId });
  const metaMessageId = await sendWhatsAppTemplate({
    ...billing,
    tenantId: input.tenantId,
    phoneNumberId: config.phoneNumberId,
    accessToken: config.accessToken,
    to: phoneNumber.slice(1),
    templateName: input.templateName,
    languageCode: ALERT_LANGUAGE,
    bodyParams: input.params,
  });
  // Meta has taken the message. Nothing below may report it as unsent.
  try {
    await recordSend(input.tenantId, { phoneNumberId: config.phoneNumberId });
    await debitMessage(input.tenantId, metaMessageId, {
      ...billing,
      actorUserId: input.userId,
      reason: "WhatsApp alert from your own number",
    });
  } catch (error) {
    console.error("[whatsapp-notification] alert sent but not recorded", metaMessageId, error);
  }
  return metaMessageId;
}
