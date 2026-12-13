import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import crypto from "node:crypto";
import { IntegrationProvider, SecretScope, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requestPublicUrl } from "./flow/flowHttp";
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
  const usesVaultUrl = integration.provider === IntegrationProvider.ZAPIER && !configuredUrl;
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
  if (!webhookUrl) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "config.webhookUrl is required.");
  const payload = JSON.stringify({
    id: crypto.randomUUID(),
    event: args.event,
    occurredAt: new Date().toISOString(),
    tenantId: args.tenantId,
    data: args.data,
  });
  const response = await requestPublicUrl(webhookUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": "NexaFlow-Integrations/1.0",
      ...(secret && !usesVaultUrl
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
