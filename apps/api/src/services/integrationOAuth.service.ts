import crypto from "node:crypto";
import {
  IntegrationProvider,
  IntegrationStatus,
  Prisma,
  SecretProvider,
  SecretScope,
  SecretStatus,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken } from "../lib/tokenCrypto";
import { getApiUrl, getWebUrl } from "./platformSettings.service";

const STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const HUBSPOT_AUTH = "https://app.hubspot.com/oauth/authorize";
const HUBSPOT_TOKEN = "https://api.hubapi.com/oauth/v1/token";

export const OAUTH_CONNECTOR_PROVIDERS = [
  IntegrationProvider.GOOGLE_SHEETS,
  IntegrationProvider.GOOGLE_CALENDAR,
  IntegrationProvider.HUBSPOT,
  IntegrationProvider.ZOHO_CRM,
  IntegrationProvider.SHOPIFY,
] as const;

type OAuthProvider = (typeof OAUTH_CONNECTOR_PROVIDERS)[number];
type OAuthMetadata = {
  label?: string;
  config?: Record<string, unknown>;
  syncMode?: string;
  shopDomain?: string;
  accountsUrl?: string;
};

function hash(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function configured(value: string | undefined) {
  const clean = value?.trim();
  return Boolean(clean && !clean.startsWith("your_") && !clean.startsWith("YOUR_"));
}

function envCredential(...names: string[]) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (configured(value)) return value!;
  }
  return null;
}

function googleCredentials() {
  const clientId = envCredential("INTEGRATIONS_GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID");
  const clientSecret = envCredential(
    "INTEGRATIONS_GOOGLE_CLIENT_SECRET",
    "GOOGLE_CLIENT_SECRET",
  );
  if (!clientId || !clientSecret) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Google connector OAuth is not configured.");
  }
  return { clientId, clientSecret };
}

function hubspotCredentials() {
  const clientId = envCredential("HUBSPOT_CLIENT_ID");
  const clientSecret = envCredential("HUBSPOT_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "HubSpot OAuth is not configured.");
  }
  return { clientId, clientSecret };
}

function zohoCredentials() {
  const clientId = envCredential("ZOHO_CLIENT_ID");
  const clientSecret = envCredential("ZOHO_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Zoho OAuth is not configured.");
  }
  return { clientId, clientSecret };
}

function shopifyCredentials() {
  const clientId = envCredential("SHOPIFY_CLIENT_ID");
  const clientSecret = envCredential("SHOPIFY_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Shopify OAuth is not configured.");
  }
  return { clientId, clientSecret };
}

function normalizeShopDomain(raw: string) {
  const value = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(value)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Shopify domain must be your-store.myshopify.com.",
    );
  }
  return value;
}

const ZOHO_ACCOUNTS_HOSTS = new Set([
  "accounts.zoho.com",
  "accounts.zoho.in",
  "accounts.zoho.eu",
  "accounts.zoho.com.au",
  "accounts.zoho.jp",
  "accounts.zoho.ca",
  "accounts.zoho.sa",
]);

function normalizeZohoAccountsUrl(raw?: string) {
  const url = new URL(raw?.trim() || "https://accounts.zoho.com");
  if (url.protocol !== "https:" || !ZOHO_ACCOUNTS_HOSTS.has(url.hostname)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unsupported Zoho accounts region.");
  }
  return `https://${url.hostname}`;
}

async function callbackUrl(kind: "google" | "hubspot" | "zoho" | "shopify") {
  const base = (await getApiUrl()).replace(/\/+$/, "");
  return `${base}/api/v1/integrations/oauth/${kind}/callback`;
}

async function createState(args: {
  tenantId: string;
  userId: string;
  provider: OAuthProvider;
  metadata: OAuthMetadata;
  codeVerifier?: string;
}) {
  const raw = crypto.randomBytes(32).toString("base64url");
  await prisma.integrationOAuthState.create({
    data: {
      tenantId: args.tenantId,
      userId: args.userId,
      provider: args.provider,
      stateHash: hash(raw),
      codeVerifierEncrypted: args.codeVerifier
        ? encryptToken(args.codeVerifier)
        : null,
      metadata: args.metadata as Prisma.InputJsonValue,
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    },
  });
  return raw;
}

export function connectorOAuthReadiness() {
  return {
    GOOGLE_SHEETS:
      configured(envCredential("INTEGRATIONS_GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID") ?? undefined) &&
      configured(envCredential("INTEGRATIONS_GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET") ?? undefined),
    GOOGLE_CALENDAR:
      configured(envCredential("INTEGRATIONS_GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID") ?? undefined) &&
      configured(envCredential("INTEGRATIONS_GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET") ?? undefined),
    HUBSPOT: configured(process.env.HUBSPOT_CLIENT_ID) && configured(process.env.HUBSPOT_CLIENT_SECRET),
    ZOHO_CRM: configured(process.env.ZOHO_CLIENT_ID) && configured(process.env.ZOHO_CLIENT_SECRET),
    SHOPIFY: configured(process.env.SHOPIFY_CLIENT_ID) && configured(process.env.SHOPIFY_CLIENT_SECRET),
  };
}

export async function startIntegrationOAuth(args: {
  tenantId: string;
  userId: string;
  provider: OAuthProvider;
  label?: string;
  config?: Record<string, unknown>;
  syncMode?: "IMPORT" | "EXPORT" | "BIDIRECTIONAL";
}) {
  const metadata: OAuthMetadata = {
    label: args.label?.trim(),
    config: args.config,
    syncMode: args.syncMode ?? "BIDIRECTIONAL",
  };
  if (
    args.provider === IntegrationProvider.GOOGLE_SHEETS ||
    args.provider === IntegrationProvider.GOOGLE_CALENDAR
  ) {
    const creds = googleCredentials();
    const verifier = crypto.randomBytes(48).toString("base64url");
    const state = await createState({ ...args, metadata, codeVerifier: verifier });
    const scopes =
      args.provider === IntegrationProvider.GOOGLE_SHEETS
        ? [
            "openid",
            "email",
            "https://www.googleapis.com/auth/spreadsheets",
          ]
        : [
            "openid",
            "email",
            "https://www.googleapis.com/auth/calendar.events",
          ];
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: await callbackUrl("google"),
      response_type: "code",
      scope: scopes.join(" "),
      access_type: "offline",
      prompt: "consent select_account",
      include_granted_scopes: "true",
      state,
      code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    return { authorizationUrl: `${GOOGLE_AUTH}?${params.toString()}` };
  }
  if (args.provider === IntegrationProvider.HUBSPOT) {
    const creds = hubspotCredentials();
    const state = await createState({ ...args, metadata });
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: await callbackUrl("hubspot"),
      scope: "oauth crm.objects.contacts.read crm.objects.contacts.write",
      state,
    });
    return { authorizationUrl: `${HUBSPOT_AUTH}?${params.toString()}` };
  }
  if (args.provider === IntegrationProvider.ZOHO_CRM) {
    const creds = zohoCredentials();
    const config = args.config ?? {};
    const accountsUrl = normalizeZohoAccountsUrl(
      typeof config.accountsUrl === "string" ? config.accountsUrl : undefined,
    );
    metadata.accountsUrl = accountsUrl;
    const state = await createState({ ...args, metadata });
    const params = new URLSearchParams({
      scope: "ZohoCRM.modules.Contacts.ALL",
      client_id: creds.clientId,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      redirect_uri: await callbackUrl("zoho"),
      state,
    });
    return { authorizationUrl: `${accountsUrl}/oauth/v2/auth?${params.toString()}` };
  }
  if (args.provider === IntegrationProvider.SHOPIFY) {
    const creds = shopifyCredentials();
    const shopDomain = normalizeShopDomain(
      typeof args.config?.shopDomain === "string" ? args.config.shopDomain : "",
    );
    metadata.shopDomain = shopDomain;
    metadata.config = { ...(args.config ?? {}), shopDomain };
    const state = await createState({ ...args, metadata });
    const params = new URLSearchParams({
      client_id: creds.clientId,
      scope: "read_customers,write_customers,read_orders,write_orders",
      redirect_uri: await callbackUrl("shopify"),
      state,
    });
    return { authorizationUrl: `https://${shopDomain}/admin/oauth/authorize?${params.toString()}` };
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This connector does not use OAuth.");
}

async function consumeState(
  rawState: string,
  allowed: readonly IntegrationProvider[],
) {
  const row = await prisma.integrationOAuthState.findUnique({
    where: { stateHash: hash(rawState) },
  });
  const now = new Date();
  if (
    !row ||
    !allowed.includes(row.provider) ||
    row.consumedAt ||
    row.expiresAt <= now
  ) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "OAuth state is invalid, expired, or used.");
  }
  const changed = await prisma.integrationOAuthState.updateMany({
    where: { id: row.id, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  });
  if (changed.count !== 1) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "OAuth callback was already consumed.");
  }
  return row;
}

async function tokenJson(response: Response) {
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "OAuth provider returned invalid JSON.");
  }
  if (!response.ok) {
    const message =
      typeof body.error_description === "string"
        ? body.error_description
        : typeof body.error === "string"
          ? body.error
          : "OAuth token exchange failed.";
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
  }
  return body;
}

async function saveOAuthIntegration(args: {
  state: Awaited<ReturnType<typeof consumeState>>;
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  tokenType?: string;
  externalAccountLabel?: string;
  extraConfig?: Record<string, unknown>;
}) {
  const metadata = args.state.metadata as OAuthMetadata;
  const expiresAt = args.expiresIn
    ? new Date(Date.now() + args.expiresIn * 1000)
    : null;
  const secretPayload = {
    accessToken: args.accessToken,
    refreshToken: args.refreshToken ?? null,
    tokenType: args.tokenType ?? "Bearer",
    expiresAt: expiresAt?.toISOString() ?? null,
  };
  return prisma.$transaction(async (tx) => {
    const secret = await tx.secretVaultEntry.create({
      data: {
        scope: SecretScope.CUSTOMER,
        tenantId: args.state.tenantId,
        provider: SecretProvider.CUSTOM,
        label: `${args.state.provider} OAuth`,
        ciphertext: encryptToken(JSON.stringify(secretPayload)),
        last4: args.accessToken.slice(-4),
        metadata: JSON.stringify({ kind: "INTEGRATION_OAUTH", provider: args.state.provider }),
        status: SecretStatus.ACTIVE,
        createdByUserId: args.state.userId,
      },
    });
    return tx.integration.create({
      data: {
        tenantId: args.state.tenantId,
        provider: args.state.provider,
        label: metadata.label || args.state.provider.replace(/_/g, " "),
        config: {
          ...(metadata.config ?? {}),
          ...(args.extraConfig ?? {}),
        } as Prisma.InputJsonValue,
        secretId: secret.id,
        externalAccountLabel: args.externalAccountLabel ?? null,
        status: IntegrationStatus.CONNECTED,
        authMethod: "OAUTH",
        syncMode: metadata.syncMode ?? "BIDIRECTIONAL",
        tokenExpiresAt: expiresAt,
        lastAuthenticatedAt: new Date(),
        nextSyncAt: new Date(),
        createdByUserId: args.state.userId,
      },
    });
  });
}

export async function completeGoogleConnectorOAuth(args: { state: string; code: string }) {
  const state = await consumeState(args.state, [
    IntegrationProvider.GOOGLE_SHEETS,
    IntegrationProvider.GOOGLE_CALENDAR,
  ]);
  const creds = googleCredentials();
  const verifier = state.codeVerifierEncrypted
    ? (await import("../lib/tokenCrypto")).decryptTokenIfNeeded(state.codeVerifierEncrypted)
    : null;
  if (!verifier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Google PKCE verifier is unavailable.");
  const response = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: args.code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: await callbackUrl("google"),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string" || typeof token.refresh_token !== "string") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Google did not return offline connector access.");
  }
  const info = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${token.access_token}` },
  }).then((res) => res.json().catch(() => ({}))) as { email?: string };
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : 3600,
    tokenType: typeof token.token_type === "string" ? token.token_type : "Bearer",
    externalAccountLabel: info.email,
  });
}

export async function completeHubspotOAuth(args: { state: string; code: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.HUBSPOT]);
  const creds = hubspotCredentials();
  const response = await fetch(HUBSPOT_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: await callbackUrl("hubspot"),
      code: args.code,
    }).toString(),
  });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "HubSpot access token missing.");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : 1800,
  });
}

export async function completeZohoOAuth(args: { state: string; code: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.ZOHO_CRM]);
  const creds = zohoCredentials();
  const metadata = state.metadata as OAuthMetadata;
  const accountsUrl = normalizeZohoAccountsUrl(metadata.accountsUrl);
  const response = await fetch(`${accountsUrl}/oauth/v2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: await callbackUrl("zoho"),
      code: args.code,
    }).toString(),
  });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Zoho access token missing.");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in_sec === "number" ? token.expires_in_sec : 3600,
    extraConfig: {
      accountsUrl,
      apiDomain: typeof token.api_domain === "string" ? token.api_domain : "https://www.zohoapis.com",
    },
  });
}

export async function completeShopifyOAuth(args: { state: string; code: string; shop?: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.SHOPIFY]);
  const creds = shopifyCredentials();
  const metadata = state.metadata as OAuthMetadata;
  const shopDomain = normalizeShopDomain(metadata.shopDomain || args.shop || "");
  if (args.shop && normalizeShopDomain(args.shop) !== shopDomain) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Shopify shop does not match OAuth state.");
  }
  const response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: creds.clientId, client_secret: creds.clientSecret, code: args.code }),
  });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Shopify access token missing.");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    externalAccountLabel: shopDomain,
    extraConfig: { shopDomain },
  });
}

export function verifyShopifyOAuthHmac(
  query: Record<string, unknown>,
): boolean {
  const provided = typeof query.hmac === "string" ? query.hmac.toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(provided)) return false;
  const secret = shopifyCredentials().clientSecret;
  const message = Object.entries(query)
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .flatMap(([key, value]) => typeof value === "string" ? [[key, value] as const] : [])
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const expected = crypto.createHmac("sha256", secret).update(message).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

export async function integrationOAuthRedirect(outcome: "success" | "error") {
  const base = (await getWebUrl()).replace(/\/+$/, "");
  return `${base}/dashboard/integrations?oauth=${outcome}`;
}
