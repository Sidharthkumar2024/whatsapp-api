import { z } from "zod";
import { AUTOMATION_EVENTS, AUTOMATION_PROVIDERS, DEFAULT_AUTOMATION_EVENTS } from "./automationConnector.service";
import { prisma, IntegrationProvider, IntegrationStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { assertIntegrationConnectionCapacity } from "./planConnectionLimits.service";
import { lockPlanConnectionTenant } from "./planEntitlements.service";

// =====================================================================
// Integrations Hub service (Complete Planning PDF §2.22, Phase 11).
// A connector catalog + per-tenant connections. Non-secret config is
// stored on the Integration row; credentials are referenced by secretId
// in the encrypted Secret Vault. Per-connector data sync lands later.
// =====================================================================

import { getConnector } from "./integrationCatalog";
export { CONNECTOR_CATALOG, getConnectorCatalog, getConnector } from "./integrationCatalog";
export type { Connector, ConnectorAuth, ConnectorCategory } from "./integrationCatalog";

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

/** Only events a connection can really send may be saved. */
function automationConfig(config: Record<string, unknown>) {
  if (config.events !== undefined && !z.array(z.enum(AUTOMATION_EVENTS)).max(AUTOMATION_EVENTS.length).safeParse(config.events).success) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose the events to send from the list.");
  }
  return config;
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
  const config = (AUTOMATION_PROVIDERS as readonly IntegrationProvider[]).includes(input.provider)
    ? automationConfig({ events: [...DEFAULT_AUTOMATION_EVENTS], ...((input.config ?? {}) as Record<string, unknown>) })
    : input.config;

  const row = await prisma.$transaction(async tx => {
    await assertIntegrationConnectionCapacity(tx, tenantId, input.provider);
    return tx.integration.create({
    data: {
      tenantId,
      provider: input.provider,
      label: input.label?.trim() || connector.name,
      config: (config ?? undefined) as object | undefined,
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
  if (input.config && (AUTOMATION_PROVIDERS as readonly IntegrationProvider[]).includes(existing.provider)) automationConfig(input.config as Record<string, unknown>);
  const row = await prisma.$transaction(async tx => {
    await lockPlanConnectionTenant(tx, tenantId);
    const current = await tx.integration.findFirst({ where: { id, tenantId }, select: { status: true, provider: true } });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Integration not found.");
    if (getConnector(current.provider) && (input.status ?? current.status) !== "DISABLED") await assertIntegrationConnectionCapacity(tx, tenantId, current.provider, id);
    return tx.integration.update({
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
  });
  return toSafeIntegration(row);
}

export async function disconnectIntegration(tenantId: string, id: string) {
  await findOwnedOrThrow(tenantId, id);
  await prisma.integration.delete({ where: { id } });
}
