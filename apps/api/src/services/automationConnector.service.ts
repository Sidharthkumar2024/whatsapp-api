import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import crypto from "node:crypto";
import { SecretScope, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requestPublicUrl } from "./flow/flowHttp";
import { resolveSecretValue } from "./secretVault.service";

export const AUTOMATION_PROVIDERS = [
  "ZAPIER",
  "MAKE",
  "N8N",
  "PABBLY",
  "INTEGRATELY",
  "VIASOCKET",
  "ZOHO_FLOW",
  "SLACK",
  "CUSTOM_WEBHOOK",
] as const;

/** Events a connection can send, in the order the screen lists them. */
export const AUTOMATION_EVENTS = [
  "LEAD_CREATED", "FORM_SUBMITTED", "APPOINTMENT_BOOKED", "CONTACT_TAGGED", "CONTACT_OPTED_IN", "CONTACT_OPTED_OUT",
  "CONVERSATION_ASSIGNED", "CAMPAIGN_COMPLETED", "MESSAGE_RECEIVED", "MESSAGE_SENT",
] as const;
/** Every message would use up a paid task in most tools, so those are opt-in. */
export const DEFAULT_AUTOMATION_EVENTS: readonly string[] = AUTOMATION_EVENTS.filter((event) => !event.startsWith("MESSAGE_"));

export function connectionWantsEvent(config: unknown, event: string): boolean {
  const chosen = (config as { events?: unknown } | null)?.events;
  // A connection made before events could be chosen sends nothing until its
  // owner picks them: the same tool may already be served by a webhook.
  return Array.isArray(chosen) && chosen.includes(event);
}

export type AutomationDelivery = { tenantId: string; integrationId: string; event: string; id: string; occurredAt: string; data: Record<string, unknown> };

const SLACK_TITLES: Record<string, string> = {
  LEAD_CREATED: "New lead", FORM_SUBMITTED: "WhatsApp form answered", APPOINTMENT_BOOKED: "Appointment booked", CONTACT_TAGGED: "Tag added",
  CONTACT_OPTED_IN: "Contact agreed to messages", CONTACT_OPTED_OUT: "Contact stopped messages", CONVERSATION_ASSIGNED: "Chat assigned",
  CAMPAIGN_COMPLETED: "Broadcast finished", MESSAGE_RECEIVED: "Message received", MESSAGE_SENT: "Message sent", "integration.test": "Test from Nexadly",
};

/** A short Slack message. Customer text cannot add links or mentions. */
export function slackText(event: string, data: Record<string, unknown>): string {
  const clean = (value: unknown) => String(value).slice(0, 200).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[*_~`]/g, "");
  const parts = ["name", "contactName", "title", "phoneNumber", "scheduledAt", "sentCount", "failedCount", "message"]
    .filter((key) => ["string", "number"].includes(typeof data[key]) && data[key] !== "")
    .map((key) => key === "sentCount" ? `${data[key]} sent` : key === "failedCount" ? `${data[key]} failed` : clean(data[key]));
  return [`*${SLACK_TITLES[event] ?? clean(event)}*`, ...parts].join(" · ");
}

/** The connections of one workspace that should receive this event. */
export async function automationDeliveries(tenantId: string, event: string, data: Record<string, unknown>): Promise<AutomationDelivery[]> {
  if (!(AUTOMATION_EVENTS as readonly string[]).includes(event)) return [];
  const rows = await prisma.integration.findMany({
    where: { tenantId, provider: { in: [...AUTOMATION_PROVIDERS] }, status: { in: ["CONNECTED", "ERROR"] } },
    select: { id: true, config: true },
  });
  const occurredAt = new Date().toISOString();
  return rows.filter((row) => connectionWantsEvent(row.config, event))
    .map((row) => ({ tenantId, integrationId: row.id, event, id: crypto.randomUUID(), occurredAt, data }));
}

/** Sends one queued event and shows the result on the connection. */
export async function deliverAutomationEvent(job: AutomationDelivery): Promise<void> {
  const where = { id: job.integrationId, tenantId: job.tenantId, status: { in: ["CONNECTED", "ERROR"] as ("CONNECTED" | "ERROR")[] } };
  try {
    await dispatchAutomationEvent(job);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "The event could not be delivered.";
    await prisma.integration.updateMany({ where, data: { status: "ERROR", error: message, consecutiveFailures: { increment: 1 } } });
    throw error;
  }
  await prisma.integration.updateMany({ where, data: { status: "CONNECTED", error: null, consecutiveFailures: 0, lastSyncedAt: new Date() } });
}

export async function dispatchAutomationEvent(args: {
  tenantId: string;
  integrationId: string;
  event: string;
  data: Record<string, unknown>;
  /** Stable across retries, so the receiving tool can ignore a repeat. */
  id?: string;
  occurredAt?: string;
}) {
  const integration = await prisma.integration.findFirst({
    where: {
      id: args.integrationId,
      tenantId: args.tenantId,
      provider: { in: [...AUTOMATION_PROVIDERS] },
      status: { in: ["CONNECTED", "ERROR"] },
    },
    select: { id: true, provider: true, config: true, secretId: true },
  });
  if (!integration) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Automation connector not found.");
  await assertOwnedIntegrationDispatchAllowed(args.tenantId, args.integrationId, integration.provider);
  const config = (integration.config ?? {}) as Record<string, unknown>;
  const configuredUrl = typeof config.webhookUrl === "string" ? config.webhookUrl.trim() : "";
  const secret = await resolveSecretValue(
    { scope: SecretScope.CUSTOMER, tenantId: args.tenantId },
    integration.secretId,
  );
  // Zapier Catch Hook URLs are credentials. New connections store them in the
  // vault. Keep the config URL and signing secret behavior for older hooks.
  const usesVaultUrl = integration.provider === "ZAPIER" && !configuredUrl;
  let webhookUrl = configuredUrl;
  if (usesVaultUrl) {
    try {
      const url = new URL(secret ?? "");
      if (url.origin !== "https://hooks.zapier.com" || url.username || url.password ||
          !/^\/hooks\/catch\/[^/]+\/[^/]+\/?$/.test(url.pathname)) throw new Error();
      webhookUrl = url.href;
    } catch {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Link a valid Zapier Catch Hook URL from your Secret Vault.");
    }
  }
  const slack = integration.provider === "SLACK";
  if (slack) webhookUrl = secret?.startsWith("https://hooks.slack.com/") ? secret : "";
  if (!webhookUrl) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "config.webhookUrl is required.");
  const payload = JSON.stringify(slack ? { text: slackText(args.event, args.data) } : {
    id: args.id ?? crypto.randomUUID(),
    event: args.event,
    occurredAt: args.occurredAt ?? new Date().toISOString(),
    tenantId: args.tenantId,
    data: args.data,
  });
  const response = await requestPublicUrl(webhookUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": "NexaFlow-Integrations/1.0",
      ...(secret && !usesVaultUrl && !slack
        ? { "x-nexaflow-signature": crypto.createHmac("sha256", secret).update(payload).digest("hex") }
        : {}),
    },
    body: payload,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
    beforeRequest: () => assertOwnedIntegrationDispatchAllowed(args.tenantId, args.integrationId, integration.provider),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      502,
      `Automation webhook returned HTTP ${response.status}.`,
    );
  }
  return { delivered: true, provider: integration.provider, statusCode: response.status };
}
