import crypto from "node:crypto";
import { IntegrationProvider, SecretScope, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { assertSafeOutboundUrl } from "../lib/ssrfGuard";
import { resolveSecretValue } from "./secretVault.service";

const AUTOMATION_PROVIDERS = [
  IntegrationProvider.ZAPIER,
  IntegrationProvider.MAKE,
  IntegrationProvider.N8N,
  IntegrationProvider.CUSTOM_WEBHOOK,
] as const;

export async function dispatchAutomationEvent(args: {
  tenantId: string;
  integrationId: string;
  event: string;
  data: Record<string, unknown>;
}) {
  const integration = await prisma.integration.findFirst({
    where: {
      id: args.integrationId,
      tenantId: args.tenantId,
      provider: { in: [...AUTOMATION_PROVIDERS] },
      status: "CONNECTED",
    },
    select: { id: true, provider: true, config: true, secretId: true },
  });
  if (!integration) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Automation connector not found.");
  const config = (integration.config ?? {}) as Record<string, unknown>;
  const webhookUrl = typeof config.webhookUrl === "string" ? config.webhookUrl.trim() : "";
  if (!webhookUrl) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "config.webhookUrl is required.");
  await assertSafeOutboundUrl(webhookUrl);
  const payload = JSON.stringify({
    id: crypto.randomUUID(),
    event: args.event,
    occurredAt: new Date().toISOString(),
    tenantId: args.tenantId,
    data: args.data,
  });
  const secret = await resolveSecretValue(
    { scope: SecretScope.CUSTOMER, tenantId: args.tenantId },
    integration.secretId,
  );
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": "NexaFlow-Integrations/1.0",
      ...(secret
        ? { "x-nexaflow-signature": crypto.createHmac("sha256", secret).update(payload).digest("hex") }
        : {}),
    },
    body: payload,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      502,
      `Automation webhook returned HTTP ${response.status}: ${detail.slice(0, 160)}`,
    );
  }
  return { delivered: true, provider: integration.provider, statusCode: response.status };
}
