import { prisma, IntegrationProvider, IntegrationStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Integrations Hub service (Complete Planning PDF §2.22, Phase 11).
// A connector catalog + per-tenant connections. Non-secret config is
// stored on the Integration row; credentials are referenced by secretId
// in the encrypted Secret Vault. Per-connector data sync lands later.
// =====================================================================

export type ConnectorAuth = "apikey" | "oauth" | "webhook";
export type ConnectorCategory =
  | "ecommerce"
  | "productivity"
  | "automation"
  | "payments"
  | "crm"
  | "custom";

export interface Connector {
  provider: IntegrationProvider;
  name: string;
  category: ConnectorCategory;
  authType: ConnectorAuth;
  description: string;
  supportedDirections: Array<"IMPORT" | "EXPORT">;
  codeComplete: boolean;
}

/** Static catalog of available integrations (pure). */
export const CONNECTOR_CATALOG: Connector[] = [
  { provider: IntegrationProvider.SHOPIFY, name: "Shopify", category: "ecommerce", authType: "oauth", description: "OAuth connection with signed order and customer event imports.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: IntegrationProvider.WOOCOMMERCE, name: "WooCommerce", category: "ecommerce", authType: "apikey", description: "Signed order and customer event imports.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: IntegrationProvider.SHIPROCKET, name: "Shiprocket", category: "ecommerce", authType: "webhook", description: "Receive signed shipment tracking updates from Shiprocket.", supportedDirections: ["IMPORT"], codeComplete: true },
  { provider: IntegrationProvider.GOOGLE_SHEETS, name: "Google Sheets", category: "productivity", authType: "oauth", description: "OAuth-backed bidirectional contact sync.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.GOOGLE_CALENDAR, name: "Google Calendar", category: "productivity", authType: "oauth", description: "OAuth-backed appointment event export and linked-event refresh.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.ZAPIER, name: "Zapier", category: "automation", authType: "webhook", description: "Trigger Zaps from NexaFlow events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.MAKE, name: "Make", category: "automation", authType: "webhook", description: "Trigger Make scenarios from events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.N8N, name: "n8n", category: "automation", authType: "webhook", description: "Trigger n8n workflows from events.", supportedDirections: ["EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.HUBSPOT, name: "HubSpot", category: "crm", authType: "oauth", description: "OAuth-backed bidirectional contact sync.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.ZOHO_CRM, name: "Zoho CRM", category: "crm", authType: "oauth", description: "OAuth-backed bidirectional contact sync with refresh.", supportedDirections: ["IMPORT", "EXPORT"], codeComplete: true },
  { provider: IntegrationProvider.CUSTOM_WEBHOOK, name: "Custom Webhook", category: "custom", authType: "webhook", description: "Send events to any HTTPS endpoint.", supportedDirections: ["EXPORT"], codeComplete: true },
];

export function getConnectorCatalog(): Connector[] {
  return CONNECTOR_CATALOG;
}

export function getConnector(provider: IntegrationProvider): Connector | undefined {
  return CONNECTOR_CATALOG.find((c) => c.provider === provider);
}

interface IntegrationRow {
  id: string;
  tenantId: string;
  provider: IntegrationProvider;
  label: string;
  config: unknown;
  secretId: string | null;
  externalAccountLabel: string | null;
  status: IntegrationStatus;
  lastSyncedAt: Date | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
  authMethod: string;
  syncMode: string;
  tokenExpiresAt: Date | null;
  lastAuthenticatedAt: Date | null;
  nextSyncAt: Date | null;
  consecutiveFailures: number;
}

/** Safe view — never exposes the secret itself, only whether one is linked. */
export function toSafeIntegration(row: IntegrationRow) {
  return {
    id: row.id,
    provider: row.provider,
    label: row.label,
    config: row.config ?? null,
    hasCredential: Boolean(row.secretId),
    externalAccountLabel: row.externalAccountLabel,
    status: row.status,
    lastSyncedAt: row.lastSyncedAt,
    error: row.error,
    authMethod: row.authMethod,
    syncMode: row.syncMode,
    tokenExpiresAt: row.tokenExpiresAt,
    lastAuthenticatedAt: row.lastAuthenticatedAt,
    nextSyncAt: row.nextSyncAt,
    consecutiveFailures: row.consecutiveFailures,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ---------------------------------------------------------------------
// DB-backed operations (tenant-scoped)
// ---------------------------------------------------------------------

export async function listIntegrations(tenantId: string, status?: IntegrationStatus) {
  const rows = await prisma.integration.findMany({
    where: { tenantId, ...(status ? { status } : {}) },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map(toSafeIntegration);
}

/** Verify a secretId (if given) belongs to the same tenant's vault. */
async function assertSecretOwned(tenantId: string, secretId?: string | null) {
  if (!secretId) return;
  const secret = await prisma.secretVaultEntry.findFirst({
    where: { id: secretId, tenantId },
    select: { id: true },
  });
  if (!secret) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Referenced secret was not found in your vault.",
    );
  }
}

export interface ConnectInput {
  provider: IntegrationProvider;
  label?: string;
  config?: unknown;
  secretId?: string | null;
  externalAccountLabel?: string;
  createdByUserId?: string;
  syncMode?: "IMPORT" | "EXPORT" | "BIDIRECTIONAL" | "CONFIG_ONLY";
}

export async function connectIntegration(tenantId: string, input: ConnectInput) {
  const connector = getConnector(input.provider);
  if (!connector) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unknown integration provider.");
  }
  await assertSecretOwned(tenantId, input.secretId);

  const row = await prisma.integration.create({
    data: {
      tenantId,
      provider: input.provider,
      label: input.label?.trim() || connector.name,
      config: (input.config ?? undefined) as object | undefined,
      secretId: input.secretId ?? null,
      externalAccountLabel: input.externalAccountLabel?.trim() || null,
      status: IntegrationStatus.CONNECTED,
      createdByUserId: input.createdByUserId ?? null,
      authMethod: connector.authType === "webhook" ? "WEBHOOK" : "MANUAL",
      syncMode: input.syncMode ??
        (connector.supportedDirections.length === 2
          ? "BIDIRECTIONAL"
          : connector.supportedDirections[0] ?? "CONFIG_ONLY"),
    },
  });
  return toSafeIntegration(row);
}

async function findOwnedOrThrow(tenantId: string, id: string) {
  const row = await prisma.integration.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Integration not found.");
  return row;
}

export async function getIntegration(tenantId: string, id: string) {
  return toSafeIntegration(await findOwnedOrThrow(tenantId, id));
}

export interface UpdateIntegrationInput {
  label?: string;
  config?: unknown;
  secretId?: string | null;
  externalAccountLabel?: string | null;
  status?: IntegrationStatus;
  syncMode?: "IMPORT" | "EXPORT" | "BIDIRECTIONAL" | "CONFIG_ONLY";
}

export async function updateIntegration(
  tenantId: string,
  id: string,
  input: UpdateIntegrationInput,
) {
  const existing = await findOwnedOrThrow(tenantId, id);
  if (existing.provider === "SHOPIFY" && existing.authMethod === "OAUTH" &&
      (input.externalAccountLabel !== undefined || input.secretId !== undefined ||
        (input.status === "CONNECTED" && existing.status !== "CONNECTED" && !(existing.status === "DISABLED" && existing.secretId)))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect Shopify to change its store or credentials.");
  }
  if (input.status === "CONNECTED" && existing.status === "DISABLED" &&
      (existing.provider === "SHOPIFY" || existing.provider === "WOOCOMMERCE" || existing.provider === "SHIPROCKET")) {
    const secretId = input.secretId === undefined ? existing.secretId : input.secretId;
    const secret = secretId && await prisma.secretVaultEntry.findFirst({
      where: { id: secretId, tenantId, status: "ACTIVE" }, select: { id: true },
    });
    if (!secret) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect this integration to activate it.");
  }
  if (input.secretId !== undefined) await assertSecretOwned(tenantId, input.secretId);
  const row = await prisma.integration.update({
    where: { id, tenantId },
    data: {
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
      ...(input.config !== undefined ? { config: (input.config ?? undefined) as object | undefined } : {}),
      ...(input.secretId !== undefined ? { secretId: input.secretId } : {}),
      ...(input.externalAccountLabel !== undefined
        ? { externalAccountLabel: input.externalAccountLabel }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.syncMode !== undefined ? { syncMode: input.syncMode } : {}),
    },
  });
  return toSafeIntegration(row);
}

export async function disconnectIntegration(tenantId: string, id: string) {
  await findOwnedOrThrow(tenantId, id);
  await prisma.integration.delete({ where: { id } });
}
