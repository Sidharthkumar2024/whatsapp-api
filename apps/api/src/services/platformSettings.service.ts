import { isIP } from "node:net";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken, decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { META_GRAPH_BASE } from "../lib/metaGraph";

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

const metaCreditLineFields = { metaCreditLineBusinessId: true, metaCreditLineId: true } as const;

export async function getMetaCreditLineSetup() {
  const row = await prisma.platformSetting.findUnique({
    where: { id: PLATFORM_SETTING_ID }, select: metaCreditLineFields,
  });
  return {
    businessPortfolioId: row?.metaCreditLineBusinessId ?? null,
    creditLineId: row?.metaCreditLineId ?? null,
  };
}

export async function saveMetaCreditLineSetup(
  input: { businessPortfolioId: string | null; creditLineId: string | null },
  tx: Pick<Prisma.TransactionClient, "platformSetting">,
) {
  const fields = {
    metaCreditLineBusinessId: input.businessPortfolioId,
    metaCreditLineId: input.creditLineId,
  };
  await tx.platformSetting.upsert({
    where: { id: PLATFORM_SETTING_ID }, create: { id: PLATFORM_SETTING_ID, ...fields },
    update: fields, select: { id: true },
  });
  return input;
}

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
  newCustomerTemplateId: string | null;
  appointmentBookedTemplateId: string | null;
  appointmentReminderTemplateId: string | null;
  shopifyOrderTemplateId: string | null;
  wooCommerceOrderTemplateId: string | null;
  shiprocketShipmentTemplateId: string | null;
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
        newCustomerTemplateId: true,
        appointmentBookedTemplateId: true,
        appointmentReminderTemplateId: true,
        shopifyOrderTemplateId: true,
        wooCommerceOrderTemplateId: true,
        shiprocketShipmentTemplateId: true,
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
    newCustomerTemplateId: string | null;
    appointmentBookedTemplateId: string | null;
    appointmentReminderTemplateId: string | null;
    shopifyOrderTemplateId: string | null;
    wooCommerceOrderTemplateId: string | null;
    shiprocketShipmentTemplateId: string | null;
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
      newCustomerTemplateId: row?.newCustomerTemplateId ?? null,
      appointmentBookedTemplateId: row?.appointmentBookedTemplateId ?? null,
      appointmentReminderTemplateId: row?.appointmentReminderTemplateId ?? null,
      shopifyOrderTemplateId: row?.shopifyOrderTemplateId ?? null,
      wooCommerceOrderTemplateId: row?.wooCommerceOrderTemplateId ?? null,
      shiprocketShipmentTemplateId: row?.shiprocketShipmentTemplateId ?? null,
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
  newCustomerTemplateId?: string | null;
  appointmentBookedTemplateId?: string | null;
  appointmentReminderTemplateId?: string | null;
  shopifyOrderTemplateId?: string | null;
  wooCommerceOrderTemplateId?: string | null;
  shiprocketShipmentTemplateId?: string | null;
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
    "newCustomerTemplateId",
    "appointmentBookedTemplateId",
    "appointmentReminderTemplateId",
    "shopifyOrderTemplateId",
    "wooCommerceOrderTemplateId",
    "shiprocketShipmentTemplateId",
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
    NEW_CUSTOMER: string | null;
    APPOINTMENT_BOOKED: string | null;
    APPOINTMENT_REMINDER: string | null;
    SHOPIFY_ORDER: string | null;
    WOOCOMMERCE_ORDER: string | null;
    SHIPROCKET_SHIPMENT: string | null;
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
      NEW_CUSTOMER: row?.newCustomerTemplateId ?? null,
      APPOINTMENT_BOOKED: row?.appointmentBookedTemplateId ?? null,
      APPOINTMENT_REMINDER: row?.appointmentReminderTemplateId ?? null,
      SHOPIFY_ORDER: row?.shopifyOrderTemplateId ?? null,
      WOOCOMMERCE_ORDER: row?.wooCommerceOrderTemplateId ?? null,
      SHIPROCKET_SHIPMENT: row?.shiprocketShipmentTemplateId ?? null,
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

export function isConfiguredMetaId(value: string | null): value is string {
  return value !== null && !/\D/.test(value) && /[1-9]/.test(value);
}

export function isConfiguredMetaCredential(value: string | null): value is string {
  return Boolean(
    value &&
      !/\s/.test(value) &&
      !/^(?:your[_-]|replace[_-]|change[_-]?me$|placeholder$|example$|dummy$)/i.test(value),
  );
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

// --- SuperAdmin WhatsApp API control plane -------------------------------

const TOKEN_WARNING_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export interface WhatsAppApiOverview {
  readiness: {
    status: "READY" | "ACTION_REQUIRED";
    missing: string[];
    appIdConfigured: boolean;
    appSecretConfigured: boolean;
    embeddedSignupConfigured: boolean;
    webhookVerifyTokenConfigured: boolean;
    webhookHttpsReady: boolean;
  };
  endpoints: {
    graphApiBase: string;
    webhookCallbackUrl: string;
    customerSetupUrl: string;
  };
  permissions: Array<{
    key: string;
    required: boolean;
    purpose: string;
  }>;
  workspaces: {
    total: number;
    connected: number;
    pending: number;
    needsAttention: number;
    tokenExpiring: number;
    qualityAtRisk: number;
  };
  routing: {
    configured: number;
    active: number;
    openIncidents: number;
  };
}

function isPublicHttpsWebhook(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
      return false;
    }
    const host = parsed.hostname.replace(/\.$/, "");
    if (isIP(host) === 4) {
      return !/^(?:(?:0|10|127)\.|169\.254\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(host);
    }
    if (host.startsWith("[")) {
      const ipv6 = host.slice(1, -1);
      return !/^(?:::1?$|::ffff:|f[cd]|fe[89ab])/.test(ipv6);
    }
    return host.includes(".") && !/\.(?:localhost|local|test|invalid)$/.test(host);
  } catch {
    return false;
  }
}

/**
 * Redacted WhatsApp configuration check for the SuperAdmin dashboard. Live
 * app approval, webhook reachability, and delivery require provider checks.
 * No access token, app secret, provider config, or tenant credential leaves
 * this service. All counts are platform-level by design and the route is
 * restricted to SUPER_ADMIN.
 */
export async function getWhatsAppApiOverview(): Promise<WhatsAppApiOverview> {
  const [settings, credentials, verifyToken] = await Promise.all([
    getPlatformSettingsView(),
    getMetaAppCredentials(),
    getMetaWebhookVerifyToken(),
  ]);
  const customerWhere = {
    type: { in: ["DIRECT", "BUSINESS"] },
    status: { not: "DELETED" },
  } satisfies Prisma.TenantWhereInput;
  const tokenWarningHorizon = new Date(Date.now() + TOKEN_WARNING_WINDOW_MS);
  const [
    total,
    connected,
    needsAttention,
    tokenExpiring,
    qualityAtRisk,
    routesConfigured,
    activeRoutes,
    openIncidents,
  ] = await Promise.all([
    prisma.tenant.count({ where: customerWhere }),
    prisma.tenant.count({
      where: {
        ...customerWhere,
        wabaId: { not: null },
        wabaPhoneNumber: { not: null },
        wabaAccessToken: { not: null },
      },
    }),
    prisma.tenant.count({
      where: {
        ...customerWhere,
        OR: [
          { wabaLastSyncError: { not: null } },
          { wabaAccountStatus: { in: ["BANNED", "DISABLED", "RESTRICTED"] } },
        ],
      },
    }),
    prisma.tenant.count({
      where: {
        ...customerWhere,
        wabaTokenExpiresAt: { not: null, lte: tokenWarningHorizon },
      },
    }),
    prisma.tenant.count({
      where: {
        ...customerWhere,
        wabaQualityRating: { in: ["YELLOW", "RED"] },
      },
    }),
    prisma.providerRoute.count(),
    prisma.providerRoute.count({ where: { isActive: true } }),
    prisma.providerIncident.count({
      where: { status: { in: ["OPEN", "ACKNOWLEDGED", "RECOVERING"] } },
    }),
  ]);

  const webhookCallbackUrl = `${settings.effective.apiUrl.replace(/\/+$/, "")}/webhooks/whatsapp`;
  const customerSetupUrl = `${settings.effective.webUrl.replace(/\/+$/, "")}/whatsapp-settings`;
  const webhookHttpsReady = isPublicHttpsWebhook(webhookCallbackUrl);
  const appIdConfigured = isConfiguredMetaId(credentials.appId);
  const appSecretConfigured = isConfiguredMetaCredential(credentials.appSecret);
  const embeddedSignupConfigured = isConfiguredMetaId(credentials.configId);
  const webhookVerifyTokenConfigured = isConfiguredMetaCredential(verifyToken);
  const missing: string[] = [];
  if (!appIdConfigured) missing.push("Meta App ID");
  if (!appSecretConfigured) missing.push("Meta App Secret");
  if (!embeddedSignupConfigured) missing.push("Embedded Signup configuration ID");
  if (!webhookVerifyTokenConfigured) missing.push("Webhook verify token");
  if (!webhookHttpsReady) missing.push("Public HTTPS webhook URL");

  return {
    readiness: {
      status: missing.length === 0 ? "READY" : "ACTION_REQUIRED",
      missing,
      appIdConfigured,
      appSecretConfigured,
      embeddedSignupConfigured,
      webhookVerifyTokenConfigured,
      webhookHttpsReady,
    },
    endpoints: {
      graphApiBase: META_GRAPH_BASE,
      webhookCallbackUrl,
      customerSetupUrl,
    },
    permissions: [
      {
        key: "whatsapp_business_management",
        required: true,
        purpose: "WABA, phone-number, template, quality, and account management",
      },
      {
        key: "whatsapp_business_messaging",
        required: true,
        purpose: "Send messages and receive message/status webhooks",
      },
      {
        key: "business_management",
        required: false,
        purpose: "Only when the SaaS manages customer business portfolios",
      },
    ],
    workspaces: {
      total,
      connected,
      pending: Math.max(0, total - connected),
      needsAttention,
      tokenExpiring,
      qualityAtRisk,
    },
    routing: {
      configured: routesConfigured,
      active: activeRoutes,
      openIncidents,
    },
  };
}

interface MetaAppGraphResponse {
  id?: string;
  name?: string;
  error?: { message?: string };
}

/** Validate the saved app id/secret without returning either credential. */
export async function testMetaWhatsAppApp(
  fetchImpl: typeof fetch = fetch,
): Promise<{ connected: true; appId: string; appName: string | null; graphApiBase: string }> {
  const { appId, appSecret } = await getMetaAppCredentials();
  if (!appId || !appSecret) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Save the Meta App ID and App Secret before testing the WhatsApp app.",
    );
  }
  const response = await fetchImpl(
    `${META_GRAPH_BASE}/${encodeURIComponent(appId)}?fields=id,name`,
    {
      headers: { Authorization: `Bearer ${appId}|${appSecret}` },
    },
  );
  const data = (await response.json().catch(() => ({}))) as MetaAppGraphResponse;
  if (!response.ok || !data.id) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      data.error?.message ?? `Meta Graph API returned HTTP ${response.status}.`,
    );
  }
  return {
    connected: true,
    appId: data.id,
    appName: data.name ?? null,
    graphApiBase: META_GRAPH_BASE,
  };
}
