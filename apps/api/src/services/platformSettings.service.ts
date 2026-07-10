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
  metaAppSecretCiphertext: string | null;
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
        metaAppSecretCiphertext: true,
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
  metaWebhookVerifyToken: string | null;
  /** Whether an app secret is stored — the value itself is never returned. */
  hasMetaAppSecret: boolean;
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
    metaWebhookVerifyToken: row?.metaWebhookVerifyToken ?? null,
    hasMetaAppSecret: Boolean(row?.metaAppSecretCiphertext),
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
    data.metaWebhookVerifyToken = input.metaWebhookVerifyToken?.trim() || null;
  }
  if (input.clearMetaAppSecret) {
    data.metaAppSecretCiphertext = null;
  } else if (input.metaAppSecret?.trim()) {
    data.metaAppSecretCiphertext = encryptToken(input.metaAppSecret.trim());
  }

  await prisma.platformSetting.upsert({
    where: { id: PLATFORM_SETTING_ID },
    create: { id: PLATFORM_SETTING_ID, ...data },
    update: data,
  });
  bust();
  return getPlatformSettingsView();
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
    row?.metaWebhookVerifyToken ||
    process.env.META_WEBHOOK_VERIFY_TOKEN ||
    null
  );
}
