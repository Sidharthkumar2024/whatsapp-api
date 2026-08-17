import { prisma } from "@nexaflow/db";
import { encryptToken, decryptTokenIfNeeded } from "../lib/tokenCrypto";

// =====================================================================
// Platform settings (T-050). One admin-configurable row for the platform
// domain + Meta app-level credentials, so a fresh install is set up from
// the SuperAdmin panel rather than hardcoded env. Every resolver reads
// DB → env → neutral default, so existing env-based deployments keep
// working and the panel simply overrides. Cached briefly to keep hot
// paths (email links, webhook verify) cheap.
// =====================================================================

const PLATFORM_SETTING_ID = "platform";
const CACHE_TTL_MS = 30_000;

interface PlatformSettingRow {
  webUrl: string | null;
  apiUrl: string | null;
  metaAppId: string | null;
  metaConfigId: string | null;
  metaWebhookVerifyToken: string | null;
  metaWebhookVerifyTokenCiphertext: string | null;
  metaAppSecretCiphertext: string | null;
  reviewRequestEnabled: boolean;
  reviewWabaId: string | null;
  reviewWabaPhoneNumberId: string | null;
  reviewWabaAccessTokenCiphertext: string | null;
  reviewTemplateIds: string[];
  whatsappNotificationsEnabled: boolean;
  loginAlertTemplateId: string | null;
  inboundReplyTemplateId: string | null;
  reportReadyTemplateId: string | null;
}

let cache: { row: PlatformSettingRow | null; at: number } | null = null;

async function loadRow(): Promise<PlatformSettingRow | null> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.row;
  let row: PlatformSettingRow | null = null;
  try {
    row = await prisma.platformSetting.findUnique({
      where: { id: PLATFORM_SETTING_ID },
      select: {
        webUrl: true,
        apiUrl: true,
        metaAppId: true,
        metaConfigId: true,
        metaWebhookVerifyToken: true,
        metaWebhookVerifyTokenCiphertext: true,
        metaAppSecretCiphertext: true,
        reviewRequestEnabled: true,
        reviewWabaId: true,
        reviewWabaPhoneNumberId: true,
        reviewWabaAccessTokenCiphertext: true,
        reviewTemplateIds: true,
        whatsappNotificationsEnabled: true,
        loginAlertTemplateId: true,
        inboundReplyTemplateId: true,
        reportReadyTemplateId: true,
      },
    });
  } catch (err) {
    // DB hiccup — fall back to env (resolvers below) rather than crash a hot
    // path (email link, webhook verify). Don't cache a transient failure.
    console.warn("[platform-settings] load failed; using env fallback:", (err as Error).message);
    return null;
  }
  cache = { row, at: Date.now() };
  return row;
}

/** Invalidate the cache after a write. */
function bust(): void {
  cache = null;
}

// --- Safe view (for the admin panel) ------------------------------------

export interface PlatformSettingsView {
  webUrl: string | null;
  apiUrl: string | null;
  metaAppId: string | null;
  metaConfigId: string | null;
  /** Verification token is write-only; only its presence is returned. */
  hasMetaWebhookVerifyToken: boolean;
  /** Whether an app secret is stored — the value itself is never returned. */
  hasMetaAppSecret: boolean;
  reviewRequest: {
    enabled: boolean;
    wabaId: string | null;
    phoneNumberId: string | null;
    hasAccessToken: boolean;
    templateIds: string[];
  };
  whatsappNotifications: {
    enabled: boolean;
    loginAlertTemplateId: string | null;
    inboundReplyTemplateId: string | null;
    reportReadyTemplateId: string | null;
  };
  /** Effective values actually in use right now (DB → env → default). */
  effective: {
    webUrl: string;
    apiUrl: string;
  };
}

export async function getPlatformSettingsView(): Promise<PlatformSettingsView> {
  const row = await loadRow();
  return {
    webUrl: row?.webUrl ?? null,
    apiUrl: row?.apiUrl ?? null,
    metaAppId: row?.metaAppId ?? null,
    metaConfigId: row?.metaConfigId ?? null,
    hasMetaWebhookVerifyToken: Boolean(
      row?.metaWebhookVerifyTokenCiphertext || row?.metaWebhookVerifyToken,
    ),
    hasMetaAppSecret: Boolean(row?.metaAppSecretCiphertext),
    reviewRequest: {
      enabled: row?.reviewRequestEnabled ?? false,
      wabaId: row?.reviewWabaId ?? null,
      phoneNumberId: row?.reviewWabaPhoneNumberId ?? null,
      hasAccessToken: Boolean(row?.reviewWabaAccessTokenCiphertext),
      templateIds: row?.reviewTemplateIds ?? [],
    },
    whatsappNotifications: {
      enabled: row?.whatsappNotificationsEnabled ?? false,
      loginAlertTemplateId: row?.loginAlertTemplateId ?? null,
      inboundReplyTemplateId: row?.inboundReplyTemplateId ?? null,
      reportReadyTemplateId: row?.reportReadyTemplateId ?? null,
    },
    effective: {
      webUrl: await getWebUrl(),
      apiUrl: await getApiUrl(),
    },
  };
}

export interface UpdatePlatformSettingsInput {
  webUrl?: string | null;
  apiUrl?: string | null;
  metaAppId?: string | null;
  metaConfigId?: string | null;
  metaWebhookVerifyToken?: string | null;
  /** Plaintext app secret; encrypted at rest. Omit to leave unchanged. */
  metaAppSecret?: string | null;
  /** Explicitly clear the stored app secret. */
  clearMetaAppSecret?: boolean;
  reviewRequestEnabled?: boolean;
  reviewWabaId?: string | null;
  reviewWabaPhoneNumberId?: string | null;
  reviewWabaAccessToken?: string | null;
  clearReviewWabaAccessToken?: boolean;
  reviewTemplateIds?: string[];
  whatsappNotificationsEnabled?: boolean;
  loginAlertTemplateId?: string | null;
  inboundReplyTemplateId?: string | null;
  reportReadyTemplateId?: string | null;
}

function normalizeUrl(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const t = v.trim().replace(/\/+$/, "");
  return t || null;
}

export async function updatePlatformSettings(
  input: UpdatePlatformSettingsInput,
): Promise<PlatformSettingsView> {
  const data: Record<string, unknown> = {};
  const web = normalizeUrl(input.webUrl);
  const api = normalizeUrl(input.apiUrl);
  if (web !== undefined) data.webUrl = web;
  if (api !== undefined) data.apiUrl = api;
  if (input.metaAppId !== undefined) data.metaAppId = input.metaAppId?.trim() || null;
  if (input.metaConfigId !== undefined) data.metaConfigId = input.metaConfigId?.trim() || null;
  if (input.metaWebhookVerifyToken !== undefined) {
    const verifyToken = input.metaWebhookVerifyToken?.trim();
    data.metaWebhookVerifyTokenCiphertext = verifyToken
      ? encryptToken(verifyToken)
      : null;
    data.metaWebhookVerifyToken = null;
  }
  if (input.clearMetaAppSecret) {
    data.metaAppSecretCiphertext = null;
  } else if (input.metaAppSecret?.trim()) {
    data.metaAppSecretCiphertext = encryptToken(input.metaAppSecret.trim());
  }
  if (input.reviewRequestEnabled !== undefined) {
    data.reviewRequestEnabled = input.reviewRequestEnabled;
  }
  if (input.reviewWabaId !== undefined) {
    data.reviewWabaId = input.reviewWabaId?.trim() || null;
  }
  if (input.reviewWabaPhoneNumberId !== undefined) {
    data.reviewWabaPhoneNumberId = input.reviewWabaPhoneNumberId?.trim() || null;
  }
  if (input.clearReviewWabaAccessToken) {
    data.reviewWabaAccessTokenCiphertext = null;
  } else if (input.reviewWabaAccessToken?.trim()) {
    data.reviewWabaAccessTokenCiphertext = encryptToken(
      input.reviewWabaAccessToken.trim(),
    );
  }
  if (input.reviewTemplateIds !== undefined) {
    data.reviewTemplateIds = [...new Set(input.reviewTemplateIds)].slice(0, 4);
  }
  if (input.whatsappNotificationsEnabled !== undefined) {
    data.whatsappNotificationsEnabled = input.whatsappNotificationsEnabled;
  }
  for (const key of [
    "loginAlertTemplateId",
    "inboundReplyTemplateId",
    "reportReadyTemplateId",
  ] as const) {
    if (input[key] !== undefined) data[key] = input[key]?.trim() || null;
  }

  await prisma.platformSetting.upsert({
    where: { id: PLATFORM_SETTING_ID },
    create: { id: PLATFORM_SETTING_ID, ...data },
    update: data,
  });
  bust();
  return getPlatformSettingsView();
}

export interface PlatformWhatsAppNotificationConfig {
  enabled: boolean;
  phoneNumberId: string | null;
  accessToken: string | null;
  templateIds: {
    LOGIN_ALERT: string | null;
    INBOUND_REPLY: string | null;
    REPORT_READY: string | null;
  };
}

/** Server-only notification config. Reuses the centrally managed sender. */
export async function getPlatformWhatsAppNotificationConfig(): Promise<PlatformWhatsAppNotificationConfig> {
  const row = await loadRow();
  return {
    enabled: row?.whatsappNotificationsEnabled ?? false,
    phoneNumberId: row?.reviewWabaPhoneNumberId ?? null,
    accessToken: row?.reviewWabaAccessTokenCiphertext
      ? decryptTokenIfNeeded(row.reviewWabaAccessTokenCiphertext)
      : null,
    templateIds: {
      LOGIN_ALERT: row?.loginAlertTemplateId ?? null,
      INBOUND_REPLY: row?.inboundReplyTemplateId ?? null,
      REPORT_READY: row?.reportReadyTemplateId ?? null,
    },
  };
}

export interface PlatformReviewRequestConfig {
  enabled: boolean;
  wabaId: string | null;
  phoneNumberId: string | null;
  accessToken: string | null;
  templateIds: string[];
}

/** Decrypted server-only config for centrally managed review requests. */
export async function getPlatformReviewRequestConfig(): Promise<PlatformReviewRequestConfig> {
  const row = await loadRow();
  return {
    enabled: row?.reviewRequestEnabled ?? false,
    wabaId: row?.reviewWabaId ?? null,
    phoneNumberId: row?.reviewWabaPhoneNumberId ?? null,
    accessToken: row?.reviewWabaAccessTokenCiphertext
      ? decryptTokenIfNeeded(row.reviewWabaAccessTokenCiphertext)
      : null,
    templateIds: row?.reviewTemplateIds ?? [],
  };
}

// --- Resolvers (DB → env → neutral default) -----------------------------

/** Platform web (frontend) base URL. */
export async function getWebUrl(): Promise<string> {
  const row = await loadRow();
  return row?.webUrl || process.env.WEB_URL || "http://localhost:3000";
}

/** Platform API base URL. */
export async function getApiUrl(): Promise<string> {
  const row = await loadRow();
  return row?.apiUrl || process.env.API_URL || "http://localhost:3001";
}

export interface MetaAppCredentials {
  appId: string | null;
  appSecret: string | null;
  configId: string | null;
}

/** Meta app-level credentials for Embedded Signup (decrypted secret). */
export async function getMetaAppCredentials(): Promise<MetaAppCredentials> {
  const row = await loadRow();
  const appSecret = row?.metaAppSecretCiphertext
    ? decryptTokenIfNeeded(row.metaAppSecretCiphertext)
    : process.env.META_APP_SECRET ?? null;
  return {
    appId: row?.metaAppId || process.env.META_APP_ID || null,
    appSecret: appSecret || null,
    configId: row?.metaConfigId || process.env.META_CONFIG_ID || null,
  };
}

/** Meta webhook verify token (Embedded Signup / IG / FB handshake). */
export async function getMetaWebhookVerifyToken(): Promise<string | null> {
  const row = await loadRow();
  return (
    (row?.metaWebhookVerifyTokenCiphertext
      ? decryptTokenIfNeeded(row.metaWebhookVerifyTokenCiphertext)
      : row?.metaWebhookVerifyToken) ||
    process.env.META_WEBHOOK_VERIFY_TOKEN ||
    process.env.WHATSAPP_WEBHOOK_TOKEN ||
    null
  );
}
