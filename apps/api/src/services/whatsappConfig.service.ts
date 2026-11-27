import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { verifyMetaWhatsAppPhone } from "./whatsapp/metaPhoneAccess";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { assertWhatsAppNumberCapacity } from "./whatsappNumberEntitlement.service";

export interface WhatsAppConfigPublic {
  wabaId: string | null;
  metaBusinessId: string | null;
  metaBillingDirect: boolean;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  hasAccessToken: boolean;
  accessTokenPreview: string | null;
  qualityRating: string | null;
  messagingLimitTier: string | null;
  accountStatus: string | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  tokenExpiresAt: string | null;
  tokenExpiryWarning: "ok" | "warn" | "critical" | "expired" | null;
  businessName: string | null;
  businessVertical: string | null;
  businessAbout: string | null;
  businessProfileSyncedAt: string | null;
}

export const WHATSAPP_WEBHOOK_SYNC_ERROR = "Webhook subscription needs attention. Re-subscribe to receive messages.";

const publicConfigSelect = {
  wabaId: true,
  metaBusinessId: true,
  wabaPhoneNumber: true,
  wabaAccessToken: true,
  wabaDisplayPhoneNumber: true,
  wabaQualityRating: true,
  wabaMessagingLimitTier: true,
  wabaAccountStatus: true,
  wabaLastSyncedAt: true,
  wabaTokenExpiresAt: true,
  wabaLastSyncError: true,
  wabaBusinessName: true,
  wabaBusinessVertical: true,
  wabaBusinessAbout: true,
  wabaBusinessProfileSyncedAt: true,
} satisfies Prisma.TenantSelect;

interface MetaPhoneNumberStatus {
  id?: string;
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
  whatsapp_business_manager_messaging_limit?: string;
  messaging_limit_tier?: string;
  name_status?: string;
  code_verification_status?: string;
  platform_type?: string;
  status?: string;
  throughput?: { level?: string };
  health_status?: { can_send_message?: string; entities?: unknown };
  error?: { message?: string; code?: number; type?: string };
}

export async function fetchMetaPhoneStatus(phoneNumberId: string, accessToken: string, fields: string[]) {
  const url = `${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}?fields=${encodeURIComponent(fields.join(","))}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const data = ((await response.json().catch(() => null)) ?? {}) as MetaPhoneNumberStatus;
  return { response, data };
}

function tokenPreview(token: string | null): string | null {
  if (!token) return null;
  if (token.length <= 12) return `${token.slice(0, 3)}...`;
  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

function tokenExpiryWarning(
  expiresAt: Date | null,
): "ok" | "warn" | "critical" | "expired" | null {
  if (!expiresAt) return null;
  const ms = expiresAt.getTime() - Date.now();
  const days = ms / (24 * 60 * 60 * 1000);
  if (ms <= 0) return "expired";
  if (days <= 3) return "critical";
  if (days <= 14) return "warn";
  return "ok";
}

function toPublicConfig(tenant: Prisma.TenantGetPayload<{ select: typeof publicConfigSelect }>): WhatsAppConfigPublic {
  const metaBusinessId = parseVerifiedMetaBusinessId(tenant.metaBusinessId);
  return {
    wabaId: tenant.wabaId,
    metaBusinessId,
    metaBillingDirect: Boolean(metaBusinessId && tenant.wabaId && tenant.wabaPhoneNumber && tenant.wabaAccessToken),
    phoneNumberId: tenant.wabaPhoneNumber,
    displayPhoneNumber: tenant.wabaDisplayPhoneNumber,
    hasAccessToken: Boolean(tenant.wabaAccessToken),
    accessTokenPreview: tokenPreview(tenant.wabaAccessToken),
    qualityRating: tenant.wabaQualityRating,
    messagingLimitTier: tenant.wabaMessagingLimitTier,
    accountStatus: tenant.wabaAccountStatus,
    lastSyncedAt: tenant.wabaLastSyncedAt?.toISOString() ?? null,
    lastSyncError: tenant.wabaLastSyncError,
    tokenExpiresAt: tenant.wabaTokenExpiresAt?.toISOString() ?? null,
    tokenExpiryWarning: tokenExpiryWarning(tenant.wabaTokenExpiresAt),
    businessName: tenant.wabaBusinessName,
    businessVertical: tenant.wabaBusinessVertical,
    businessAbout: tenant.wabaBusinessAbout,
    businessProfileSyncedAt:
      tenant.wabaBusinessProfileSyncedAt?.toISOString() ?? null,
  };
}

export async function getWhatsAppConfig(
  tenantId: string,
): Promise<WhatsAppConfigPublic> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: publicConfigSelect,
  });
  if (!tenant) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
  }
  return toPublicConfig(tenant);
}

export async function claimPrimaryWhatsAppNumber(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; wabaId: string | null; phoneNumberId: string; displayPhoneNumber: string | null },
): Promise<void> {
  const { tenantId, wabaId, phoneNumberId, displayPhoneNumber } = input;
  // Older workspaces can have a primary phone on Tenant without a mirror row.
  const [legacyClash, byNumber] = await Promise.all([
    tx.tenant.findFirst({
      where: { id: { not: tenantId }, OR: [{ wabaPhoneNumber: phoneNumberId }, ...(wabaId ? [{ wabaId }] : [])] },
      select: { id: true },
    }),
    tx.wabaNumber.findUnique({ where: { phoneNumberId }, select: { id: true, tenantId: true } }),
  ]);
  if (legacyClash || (byNumber && byNumber.tenantId !== tenantId)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This WhatsApp account or phone number is already connected to another account.");
  }

  await assertWhatsAppNumberCapacity(tx, tenantId, phoneNumberId, true);

  // Conversations hold the mirror row ID. Leave an old number's ID intact so
  // its historical conversations cannot start sending from the new primary.
  await tx.wabaNumber.updateMany({
    where: { tenantId, isPrimary: true, phoneNumberId: { not: phoneNumberId } },
    data: { isPrimary: false, status: "DISABLED" },
  });
  const mirror = { wabaId, displayPhoneNumber, accessToken: null, isPrimary: true, status: "ACTIVE" };
  if (byNumber) {
    await tx.wabaNumber.update({ where: { id: byNumber.id }, data: mirror });
  } else {
    await tx.wabaNumber.create({ data: { tenantId, phoneNumberId, ...mirror } });
  }
}

export function rethrowWhatsAppConnectionError(error: unknown): never {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "P2002" || code === "P2034") {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The WhatsApp connection changed while saving. Reload and check the account before retrying.");
  }
  throw error;
}

export async function updateWhatsAppConfig(
  tenantId: string,
  input: {
    wabaId?: string | null;
    phoneNumberId?: string | null;
    accessToken?: string | null;
    clearAccessToken?: boolean;
  },
): Promise<WhatsAppConfigPublic> {
  const before = await prisma.tenant.findUnique({ where: { id: tenantId }, select: publicConfigSelect });
  if (!before) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
  const wabaId = input.wabaId === undefined ? before.wabaId : input.wabaId || null;
  const phoneNumberId = input.phoneNumberId === undefined ? before.wabaPhoneNumber : input.phoneNumberId || null;
  const changesIdentity = wabaId !== before.wabaId || phoneNumberId !== before.wabaPhoneNumber;
  const newToken = input.clearAccessToken ? null : input.accessToken;
  let verifiedDisplayPhoneNumber: string | null = null;
  if ((changesIdentity || newToken) && (wabaId || phoneNumberId)) {
    if (!phoneNumberId || !newToken) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a phone number ID and a Meta access token to verify this connection.");
    }
    const phone = await verifyMetaWhatsAppPhone({ phoneNumberId, wabaId, accessToken: newToken });
    verifiedDisplayPhoneNumber = phone.display_phone_number ?? null;
  }

  try {
    const tenant = await prisma.$transaction(async (tx) => {
      const current = await tx.tenant.findUnique({ where: { id: tenantId }, select: publicConfigSelect });
      if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
      if (current.wabaId !== before.wabaId || current.wabaPhoneNumber !== before.wabaPhoneNumber ||
        current.wabaAccessToken !== before.wabaAccessToken || current.metaBusinessId !== before.metaBusinessId) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "The WhatsApp connection changed while saving. Reload and check the account before retrying.");
      }
      const replacesToken = changesIdentity || input.clearAccessToken || input.accessToken !== undefined;
      const displayPhoneNumber = changesIdentity ? verifiedDisplayPhoneNumber : current.wabaDisplayPhoneNumber;
      if (changesIdentity && phoneNumberId) {
        await claimPrimaryWhatsAppNumber(tx, { tenantId, wabaId, phoneNumberId, displayPhoneNumber });
      } else if (changesIdentity && !phoneNumberId) {
        await tx.wabaNumber.updateMany({
          where: { tenantId, isPrimary: true },
          data: { isPrimary: false, status: "DISABLED" },
        });
      }
      return tx.tenant.update({
        where: { id: tenantId },
        data: {
          wabaId,
          wabaPhoneNumber: phoneNumberId,
          metaBusinessId: replacesToken ? null : undefined,
          wabaAccessToken: replacesToken
            ? newToken ? encryptToken(newToken) : null
            : undefined,
          wabaLastSyncError: replacesToken ? null : undefined,
          wabaTokenExpiresAt: replacesToken ? null : undefined,
          wabaTokenExpiryWarnedAt: replacesToken ? null : undefined,
          wabaDisplayPhoneNumber: displayPhoneNumber,
          ...(changesIdentity && {
            wabaQualityRating: null,
            wabaMessagingLimitTier: null,
            wabaAccountStatus: null,
            wabaLastSyncedAt: null,
            wabaBusinessName: null,
            wabaBusinessVertical: null,
            wabaBusinessAbout: null,
            wabaBusinessProfileSyncedAt: null,
          }),
        },
        select: publicConfigSelect,
      });
    }, { isolationLevel: "Serializable" });
    return toPublicConfig(tenant);
  } catch (error) {
    rethrowWhatsAppConnectionError(error);
  }
}

export async function syncWhatsAppBusinessStatus(
  tenantId: string,
): Promise<WhatsAppConfigPublic> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { wabaPhoneNumber: true, wabaAccessToken: true, wabaLastSyncError: true },
  });
  if (!tenant?.wabaPhoneNumber || !tenant?.wabaAccessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp phone number ID and access token are required before syncing.",
    );
  }

  // Decrypt before bearing it as a Meta Graph token.
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp access token failed to decrypt.",
    );
  }

  const fields = [
    "display_phone_number",
    "verified_name",
    "quality_rating",
    "whatsapp_business_manager_messaging_limit",
    "name_status",
    "code_verification_status",
    "platform_type",
    "throughput",
  ];
  const { response, data } = await fetchMetaPhoneStatus(tenant.wabaPhoneNumber, accessToken, fields);
  const connection = {
    id: tenantId,
    wabaPhoneNumber: tenant.wabaPhoneNumber,
    wabaAccessToken: tenant.wabaAccessToken,
  };
  const needsWebhookSubscription = tenant.wabaLastSyncError === WHATSAPP_WEBHOOK_SYNC_ERROR;
  if (!response.ok) {
    const message =
      data.error?.message ?? `Meta Graph API returned HTTP ${response.status}.`;
    const updated = await prisma.tenant.update({
      where: connection,
      data: {
        wabaLastSyncedAt: new Date(),
        wabaLastSyncError: needsWebhookSubscription ? undefined : message,
      },
      select: publicConfigSelect,
    });
    return toPublicConfig(updated);
  }

  const accountStatus =
    data.name_status ??
    data.code_verification_status ??
    data.platform_type ??
    null;
  const updated = await prisma.tenant.update({
    where: connection,
    data: {
      wabaDisplayPhoneNumber: data.display_phone_number ?? null,
      // The phone-number endpoint is the source of truth for the name Meta
      // has actually verified. Persist it during the existing health sync so
      // every panel reads the same value without a second Graph API request.
      wabaBusinessName: data.verified_name ?? undefined,
      wabaQualityRating: data.quality_rating ?? null,
      wabaMessagingLimitTier:
        data.whatsapp_business_manager_messaging_limit ?? data.messaging_limit_tier ?? data.throughput?.level ?? null,
      wabaAccountStatus: accountStatus,
      wabaLastSyncedAt: new Date(),
      wabaLastSyncError: needsWebhookSubscription ? undefined : null,
    },
    select: publicConfigSelect,
  });

  return toPublicConfig(updated);
}
