import {
  IntegrationProvider,
  SecretScope,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken } from "../lib/tokenCrypto";
import { resolveSecretValue } from "./secretVault.service";

const EXPIRY_SKEW_MS = 5 * 60 * 1000;

interface OAuthCredential {
  accessToken: string;
  refreshToken?: string | null;
  tokenType?: string;
  expiresAt?: string | null;
}

interface OwnedIntegration {
  id: string;
  tenantId: string;
  provider: IntegrationProvider;
  secretId: string | null;
  authMethod: string;
  tokenExpiresAt: Date | null;
  config: unknown;
}

function envRequired(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || value.startsWith("your_") || value.startsWith("YOUR_")) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `${name} is not configured.`);
  }
  return value;
}

// The Zoho token endpoint host comes from tenant-controlled integration.config.
// It MUST be restricted to Zoho's real regional accounts hosts — otherwise a
// tenant admin could point the refresh at an attacker server and exfiltrate the
// platform-wide Zoho client secret + the tenant refresh token (and SSRF any
// internal host). Mirrors normalizeZohoAccountsUrl in integrationOAuth.service.
const ZOHO_ACCOUNTS_HOSTS = new Set([
  "accounts.zoho.com",
  "accounts.zoho.in",
  "accounts.zoho.eu",
  "accounts.zoho.com.au",
  "accounts.zoho.jp",
  "accounts.zoho.ca",
  "accounts.zoho.sa",
]);

function normalizeZohoAccountsUrl(raw?: string): string {
  let url: URL;
  try {
    url = new URL(raw?.trim() || "https://accounts.zoho.com");
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid Zoho accounts URL.");
  }
  if (url.protocol !== "https:" || !ZOHO_ACCOUNTS_HOSTS.has(url.hostname)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Unsupported Zoho accounts region.",
    );
  }
  return `https://${url.hostname}`;
}

function parseStoredCredential(raw: string): OAuthCredential {
  try {
    const parsed = JSON.parse(raw) as Partial<OAuthCredential>;
    if (typeof parsed.accessToken === "string" && parsed.accessToken.trim()) {
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        tokenType: parsed.tokenType,
        expiresAt: parsed.expiresAt,
      };
    }
  } catch {
    // Legacy/manual connections store a raw bearer/API token.
  }
  if (!raw.trim()) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Connector credential is empty.");
  }
  return { accessToken: raw.trim() };
}

function shouldRefresh(row: OwnedIntegration, credential: OAuthCredential): boolean {
  if (row.authMethod !== "OAUTH" || !credential.refreshToken) return false;
  const expiry = row.tokenExpiresAt ??
    (credential.expiresAt ? new Date(credential.expiresAt) : null);
  return Boolean(expiry && expiry.getTime() <= Date.now() + EXPIRY_SKEW_MS);
}

async function tokenResponse(response: Response): Promise<Record<string, unknown>> {
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || typeof body.access_token !== "string") {
    const detail = typeof body.error_description === "string"
      ? body.error_description
      : typeof body.error === "string"
        ? body.error
        : `HTTP ${response.status}`;
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, `Connector token refresh failed: ${detail}`);
  }
  return body;
}

async function refreshCredential(
  row: OwnedIntegration,
  credential: OAuthCredential,
): Promise<OAuthCredential> {
  const refreshToken = credential.refreshToken!;
  let response: Response;
  if (
    row.provider === IntegrationProvider.GOOGLE_SHEETS ||
    row.provider === IntegrationProvider.GOOGLE_CALENDAR
  ) {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.INTEGRATIONS_GOOGLE_CLIENT_ID?.trim() || envRequired("GOOGLE_CLIENT_ID"),
        client_secret: process.env.INTEGRATIONS_GOOGLE_CLIENT_SECRET?.trim() || envRequired("GOOGLE_CLIENT_SECRET"),
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } else if (row.provider === IntegrationProvider.HUBSPOT) {
    response = await fetch("https://api.hubapi.com/oauth/v1/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: envRequired("HUBSPOT_CLIENT_ID"),
        client_secret: envRequired("HUBSPOT_CLIENT_SECRET"),
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } else if (row.provider === IntegrationProvider.ZOHO_CRM) {
    const cfg = (row.config ?? {}) as Record<string, unknown>;
    // Validate against the Zoho host allowlist — never fetch an arbitrary,
    // tenant-supplied URL with the platform client secret in the body.
    const accountsUrl = normalizeZohoAccountsUrl(
      typeof cfg.accountsUrl === "string" ? cfg.accountsUrl : undefined,
    );
    response = await fetch(`${accountsUrl}/oauth/v2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: envRequired("ZOHO_CLIENT_ID"),
        client_secret: envRequired("ZOHO_CLIENT_SECRET"),
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } else {
    return credential;
  }

  const token = await tokenResponse(response);
  const expiresIn = typeof token.expires_in === "number"
    ? token.expires_in
    : typeof token.expires_in_sec === "number"
      ? token.expires_in_sec
      : 3600;
  return {
    accessToken: token.access_token as string,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : refreshToken,
    tokenType: typeof token.token_type === "string" ? token.token_type : credential.tokenType,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

async function persistRefreshedCredential(
  row: OwnedIntegration,
  credential: OAuthCredential,
) {
  const expiresAt = credential.expiresAt ? new Date(credential.expiresAt) : null;
  await prisma.$transaction([
    prisma.secretVaultEntry.update({
      where: { id: row.secretId! },
      data: {
        ciphertext: encryptToken(JSON.stringify(credential)),
        last4: credential.accessToken.slice(-4),
        lastRotatedAt: new Date(),
      },
    }),
    prisma.integration.update({
      where: { id: row.id },
      data: { tokenExpiresAt: expiresAt, lastAuthenticatedAt: new Date() },
    }),
  ]);
}

export async function getConnectorCredential(
  tenantId: string,
  integrationId: string,
): Promise<{ token: string; config: Record<string, unknown>; provider: IntegrationProvider }> {
  const row = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId },
    select: {
      id: true,
      tenantId: true,
      provider: true,
      secretId: true,
      authMethod: true,
      tokenExpiresAt: true,
      config: true,
    },
  });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Integration not found.");
  const raw = await resolveSecretValue(
    { scope: SecretScope.CUSTOMER, tenantId },
    row.secretId,
  );
  if (!raw) throw new ApiError(ErrorCodes.CONFLICT, 409, "Connector credential is missing or disabled.");
  let credential = parseStoredCredential(raw);
  if (shouldRefresh(row, credential)) {
    credential = await refreshCredential(row, credential);
    await persistRefreshedCredential(row, credential);
  }
  return {
    token: credential.accessToken,
    config: (row.config ?? {}) as Record<string, unknown>,
    provider: row.provider,
  };
}
