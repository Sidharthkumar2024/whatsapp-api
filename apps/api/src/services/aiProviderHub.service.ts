import {
  prisma,
  AiProviderKey,
  AiProviderKind,
  AiProviderStatus,
  Prisma,
  SecretScope,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { CUSTOMER_AI_MODULES, type CustomerAiModule, voiceReasoningVendor } from "../lib/aiProviderModules";
import { type SecretContext, safeParseMetadata } from "./secretVault.service";

// =====================================================================
// AI Provider Hub service (Complete Planning PDF §2.10 / Phase 4).
//
// A scoped registry of AI providers + models with a fallback order.
// Scope + owning tenant are derived from the caller (reusing the vault's
// deriveSecretContext), so PLATFORM / PARTNER / CUSTOMER provider configs
// stay isolated. A config may point at an encrypted key in the Secret
// Vault (secretId); that pointer is validated within the same scope so a
// config can only reference a secret it owns.
//
// This slice ships the registry + fallback-chain resolution. Cost-manager
// aggregation (AiUsage) and live fallback execution wired into ai.service
// follow in later slices.
// =====================================================================

export {
  type SecretContext as ProviderContext,
  deriveSecretContext as deriveProviderContext,
} from "./secretVault.service";

export interface SafeProviderConfig {
  id: string;
  scope: string;
  tenantId: string | null;
  provider: AiProviderKey;
  kind: AiProviderKind;
  label: string;
  secretId: string | null;
  hasKey: boolean;
  defaultModel: string | null;
  models: string[];
  baseUrl: string | null;
  priority: number;
  isDefault: boolean;
  status: AiProviderStatus;
  metadata: unknown;
  modules?: CustomerAiModule[] | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ProviderRow {
  id: string;
  scope: string;
  tenantId: string | null;
  provider: AiProviderKey;
  kind: AiProviderKind;
  label: string;
  secretId: string | null;
  defaultModel: string | null;
  models: string[];
  baseUrl: string | null;
  priority: number;
  isDefault: boolean;
  status: AiProviderStatus;
  metadata: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const modulesMetadataKey = "nexaFlowCustomerModulesV1";

function isCustomerText(scope: string, kind: AiProviderKind): boolean {
  return scope === SecretScope.CUSTOMER && kind === AiProviderKind.TEXT;
}

function metadataRecord(metadata: unknown): Record<string, unknown> | null {
  return metadata !== null && typeof metadata === "object" && !Array.isArray(metadata)
    ? metadata as Record<string, unknown>
    : null;
}

function modulesFromMetadata(metadata: unknown): CustomerAiModule[] | null {
  const modules = metadataRecord(metadata)?.[modulesMetadataKey];
  return Array.isArray(modules) ? CUSTOMER_AI_MODULES.filter((module) => modules.includes(module)) : null;
}

function publicMetadata(metadata: unknown): unknown {
  const record = metadataRecord(metadata);
  if (!record || !Object.prototype.hasOwnProperty.call(record, modulesMetadataKey)) return metadata;
  const { [modulesMetadataKey]: _reserved, ...ordinary } = record;
  return Object.keys(ordinary).length ? ordinary : null;
}

function writeMetadata(previous: string | null, metadata: unknown, modules: CustomerAiModule[] | null | undefined): string | null {
  const current = safeParseMetadata(previous);
  const ordinary = publicMetadata(metadata === undefined ? current : metadata);
  const selection = modules === undefined ? modulesFromMetadata(current) : modules;
  if (selection === null) return ordinary == null ? null : JSON.stringify(ordinary);
  return JSON.stringify({
    ...metadataRecord(ordinary),
    [modulesMetadataKey]: CUSTOMER_AI_MODULES.filter((module) => selection.includes(module)),
  });
}

function assertModuleAssignment(
  scope: SecretScope,
  kind: AiProviderKind,
  provider: AiProviderKey,
  baseUrl: string | null | undefined,
  modules: CustomerAiModule[] | null | undefined,
) {
  if (modules === undefined) return;
  if (!isCustomerText(scope, kind)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Module selection is available for customer text providers.");
  }
  if (modules?.includes("VOICE_PREVIEW") && !voiceReasoningVendor(provider, baseUrl)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Voice Preview requires an OpenAI, Claude, or Gemini connection on its standard endpoint.");
  }
  if (provider === AiProviderKey.REPLICATE && modules?.some(module => module === "COPYWRITING" || module === "ADS_OPTIMIZER")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Copywriting and Ads optimizer require a supported text AI provider. Replicate is for images.");
  }
}

// ---------------------------------------------------------------------
// Pure helpers (unit-tested without a DB)
// ---------------------------------------------------------------------

export function toSafeProviderConfig(row: ProviderRow): SafeProviderConfig {
  const metadata = safeParseMetadata(row.metadata);
  return {
    id: row.id,
    scope: row.scope,
    tenantId: row.tenantId,
    provider: row.provider,
    kind: row.kind,
    label: row.label,
    secretId: row.secretId,
    hasKey: Boolean(row.secretId),
    defaultModel: row.defaultModel,
    models: row.models,
    baseUrl: row.baseUrl,
    priority: row.priority,
    isDefault: row.isDefault,
    status: row.status,
    metadata: publicMetadata(metadata),
    ...(isCustomerText(row.scope, row.kind) ? { modules: modulesFromMetadata(metadata) } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Order configs into a fallback chain: the default first, then by
 * ascending priority (lower = tried sooner), ties broken by oldest first.
 * DISABLED configs are dropped — they never participate in fallback.
 */
export function orderProviderChain<
  T extends {
    status: AiProviderStatus;
    isDefault: boolean;
    priority: number;
    createdAt: Date;
  },
>(configs: T[]): T[] {
  return configs
    .filter((c) => c.status === AiProviderStatus.ACTIVE)
    .slice()
    .sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
}

// ---------------------------------------------------------------------
// DB-backed operations (always scoped to the caller's context)
// ---------------------------------------------------------------------

export interface ListProvidersFilter {
  kind?: AiProviderKind;
  includeDisabled?: boolean;
}

export async function listProviders(
  ctx: SecretContext,
  filter: ListProvidersFilter = {},
): Promise<SafeProviderConfig[]> {
  const rows = await prisma.aiProviderConfig.findMany({
    where: {
      scope: ctx.scope,
      tenantId: ctx.tenantId,
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.includeDisabled ? {} : { status: AiProviderStatus.ACTIVE }),
    },
    orderBy: [{ kind: "asc" }, { priority: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toSafeProviderConfig);
}

/** Verify a secretId (if given) belongs to the caller's scope/tenant. */
async function assertSecretOwned(
  ctx: SecretContext,
  secretId: string | null | undefined,
): Promise<void> {
  if (!secretId) return;
  const secret = await prisma.secretVaultEntry.findFirst({
    where: { id: secretId, scope: ctx.scope, tenantId: ctx.tenantId },
    select: { id: true },
  });
  if (!secret) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Referenced secret was not found in your vault scope.",
    );
  }
}

export interface CreateProviderInput {
  provider: AiProviderKey;
  kind?: AiProviderKind;
  label: string;
  secretId?: string | null;
  defaultModel?: string | null;
  models?: string[];
  baseUrl?: string | null;
  priority?: number;
  isDefault?: boolean;
  status?: AiProviderStatus;
  metadata?: unknown;
  modules?: CustomerAiModule[] | null;
  createdByUserId?: string;
}

export async function createProvider(
  ctx: SecretContext,
  input: CreateProviderInput,
): Promise<SafeProviderConfig> {
  const label = input.label.trim();
  if (!label) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A label is required.");
  }
  const kind = input.kind ?? AiProviderKind.TEXT;
  assertModuleAssignment(ctx.scope, kind, input.provider, input.baseUrl, input.modules);
  await assertSecretOwned(ctx, input.secretId);

  const clash = await prisma.aiProviderConfig.findFirst({
    where: {
      scope: ctx.scope,
      tenantId: ctx.tenantId,
      provider: input.provider,
      kind,
      label,
    },
    select: { id: true },
  });
  if (clash) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      `A ${input.provider} (${kind}) provider named "${label}" already exists.`,
    );
  }

  const row = await prisma.aiProviderConfig.create({
    data: {
      scope: ctx.scope,
      tenantId: ctx.tenantId,
      provider: input.provider,
      kind,
      label,
      secretId: input.secretId ?? null,
      defaultModel: input.defaultModel ?? null,
      models: input.models ?? [],
      baseUrl: input.baseUrl ?? null,
      priority: input.priority ?? 100,
      isDefault: input.isDefault ?? false,
      status: input.status,
      metadata: writeMetadata(null, input.metadata, input.modules),
      createdByUserId: input.createdByUserId ?? null,
    },
  });

  // A brand-new default must be the only default for its scope/kind.
  if (row.isDefault) {
    await prisma.aiProviderConfig.updateMany({
      where: {
        scope: ctx.scope,
        tenantId: ctx.tenantId,
        kind,
        id: { not: row.id },
      },
      data: { isDefault: false },
    });
  }
  return toSafeProviderConfig(row);
}

async function findOwnedOrThrow(ctx: SecretContext, id: string) {
  const row = await prisma.aiProviderConfig.findFirst({
    where: { id, scope: ctx.scope, tenantId: ctx.tenantId },
  });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Provider config not found.");
  }
  return row;
}

export async function getProvider(
  ctx: SecretContext,
  id: string,
): Promise<SafeProviderConfig> {
  return toSafeProviderConfig(await findOwnedOrThrow(ctx, id));
}

export interface UpdateProviderInput {
  label?: string;
  secretId?: string | null;
  defaultModel?: string | null;
  models?: string[];
  baseUrl?: string | null;
  priority?: number;
  status?: AiProviderStatus;
  metadata?: unknown;
  modules?: CustomerAiModule[] | null;
}

export async function updateProvider(
  ctx: SecretContext,
  id: string,
  input: UpdateProviderInput,
): Promise<SafeProviderConfig> {
  const current = await findOwnedOrThrow(ctx, id);
  const effectiveModules = input.modules === undefined && input.baseUrl !== undefined
    ? modulesFromMetadata(safeParseMetadata(current.metadata)) ?? undefined
    : input.modules;
  assertModuleAssignment(
    ctx.scope, current.kind, current.provider,
    input.baseUrl === undefined ? current.baseUrl : input.baseUrl, effectiveModules,
  );
  if (input.secretId !== undefined) {
    await assertSecretOwned(ctx, input.secretId);
  }
  const writesMetadata = input.metadata !== undefined || input.modules !== undefined;
  const row = await prisma.aiProviderConfig.update({
    where: {
      id,
      scope: ctx.scope,
      tenantId: ctx.tenantId,
      ...(writesMetadata || input.baseUrl !== undefined ? { metadata: current.metadata } : {}),
      ...(input.modules?.includes("VOICE_PREVIEW") ? { baseUrl: current.baseUrl } : {}),
    },
    data: {
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
      ...(input.secretId !== undefined ? { secretId: input.secretId } : {}),
      ...(input.defaultModel !== undefined
        ? { defaultModel: input.defaultModel }
        : {}),
      ...(input.models !== undefined ? { models: input.models } : {}),
      ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(writesMetadata ? { metadata: writeMetadata(current.metadata, input.metadata, input.modules) } : {}),
    },
  }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Provider settings changed. Refresh and try again.");
    }
    throw error;
  });
  return toSafeProviderConfig(row);
}

export async function setDefaultProvider(
  ctx: SecretContext,
  id: string,
): Promise<SafeProviderConfig> {
  const target = await findOwnedOrThrow(ctx, id);
  const [, updated] = await prisma.$transaction([
    prisma.aiProviderConfig.updateMany({
      where: {
        scope: ctx.scope,
        tenantId: ctx.tenantId,
        kind: target.kind,
        id: { not: id },
      },
      data: { isDefault: false },
    }),
    prisma.aiProviderConfig.update({
      where: { id },
      data: { isDefault: true, status: AiProviderStatus.ACTIVE },
    }),
  ]);
  return toSafeProviderConfig(updated);
}

export async function deleteProvider(
  ctx: SecretContext,
  id: string,
): Promise<void> {
  await findOwnedOrThrow(ctx, id);
  await prisma.aiProviderConfig.delete({ where: { id } });
}

export interface ProviderChainEntry {
  id: string;
  label?: string;
  provider: AiProviderKey;
  kind: AiProviderKind;
  defaultModel: string | null;
  baseUrl: string | null;
  secretId: string | null;
  hasKey: boolean;
}

/**
 * Resolve the ordered fallback chain for a scope + kind. Consumers walk
 * the list, trying each provider until one succeeds.
 */
export async function resolveProviderChain(
  ctx: SecretContext,
  kind: AiProviderKind = AiProviderKind.TEXT,
  module?: CustomerAiModule,
): Promise<ProviderChainEntry[]> {
  const rows = await prisma.aiProviderConfig.findMany({
    where: {
      scope: ctx.scope,
      tenantId: ctx.tenantId,
      kind,
      status: AiProviderStatus.ACTIVE,
    },
  });
  const eligible = module && isCustomerText(ctx.scope, kind)
    ? rows.filter((row) => {
        const modules = modulesFromMetadata(safeParseMetadata(row.metadata));
        // New paid customer operations require explicit opt-in. Preserve the
        // historical null selection for Agents and Voice Preview only.
        return modules?.includes(module) ?? (module === "AI_AGENTS" || module === "VOICE_PREVIEW");
      })
    : rows;
  return orderProviderChain(eligible).map((row) => ({
    id: row.id,
    label: row.label,
    provider: row.provider,
    kind: row.kind,
    defaultModel: row.defaultModel,
    baseUrl: row.baseUrl,
    secretId: row.secretId,
    hasKey: Boolean(row.secretId),
  }));
}
