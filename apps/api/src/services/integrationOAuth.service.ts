import { assertIntegrationConnectionCapacity } from "./planConnectionLimits.service";
import { assertPlanIntegrationAllowed } from "./planEntitlements.service";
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
import { ApiError, ErrorCodes, Permissions, RolePermissions } from "@nexaflow/shared";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { shopifyBindingProof, shopifyDomain } from "../lib/shopifyDomain";
import { normalizeZohoAccountsUrl, resolveZohoCrmApiOrigin } from "../lib/zohoDomains";
import { DEFAULT_AUTOMATION_EVENTS } from "./automationConnector.service";
import { normalizeStoreUrl, publicApiBase, setupCalendlyWebhook, setupWooWebhooks, wooAuthorizeUrl } from "./oneClickConnect.service";
import { crmOrigin } from "./crmClients";
import { getApiUrl, getWebUrl } from "./platformSettings.service";

const STATE_TTL_MS = 10 * 60 * 1000;
export const INTEGRATION_OAUTH_COOKIE_TTL_MS = STATE_TTL_MS;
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
  IntegrationProvider.PIPEDRIVE,
  IntegrationProvider.SALESFORCE,
  IntegrationProvider.WOOCOMMERCE,
  IntegrationProvider.CALENDLY,
  IntegrationProvider.SLACK,
] as const;

type OAuthProvider = (typeof OAUTH_CONNECTOR_PROVIDERS)[number];
type OAuthMetadata = {
  label?: string;
  config?: Record<string, unknown>;
  syncMode?: string;
  shopDomain?: string;
  browserNonceHash?: string;
  accountsUrl?: string;
  purpose?: "DISCOUNTS";
  integrationId?: string;
  upgradeSecretId?: string | null;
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

const APP_NAMES = { PIPEDRIVE: "Pipedrive", SALESFORCE: "Salesforce", CALENDLY: "Calendly", SLACK: "Slack" } as const;

function appCredentials(provider: keyof typeof APP_NAMES) {
  const clientId = envCredential(`${provider}_CLIENT_ID`);
  const clientSecret = envCredential(`${provider}_CLIENT_SECRET`);
  if (!clientId || !clientSecret) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `${APP_NAMES[provider]} OAuth is not configured.`);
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
  const value = shopifyDomain(raw);
  if (!value) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Shopify domain must be your-store.myshopify.com.",
    );
  }
  return value;
}

async function callbackUrl(kind: "google" | "hubspot" | "zoho" | "shopify" | "pipedrive" | "salesforce" | "calendly" | "slack") {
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

function requiresBrowserBinding(provider: IntegrationProvider): boolean {
  return provider === "SHOPIFY" || provider === "GOOGLE_SHEETS" || provider === "GOOGLE_CALENDAR" ||
    provider === "PIPEDRIVE" || provider === "SALESFORCE" || provider === "CALENDLY" || provider === "SLACK";
}

async function createBoundState(args: Parameters<typeof createState>[0], redirectUri: string) {
  const secure = redirectUri.startsWith("https:");
  if (!secure && process.env.NODE_ENV === "production") {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Connector OAuth requires a public HTTPS API URL.");
  }
  const browserNonce = crypto.randomBytes(32).toString("base64url");
  const state = await createState({
    ...args,
    metadata: { ...args.metadata, browserNonceHash: hash(browserNonce) },
  });
  return { state, browserNonce, secure };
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
    PIPEDRIVE: configured(process.env.PIPEDRIVE_CLIENT_ID) && configured(process.env.PIPEDRIVE_CLIENT_SECRET),
    SALESFORCE: configured(process.env.SALESFORCE_CLIENT_ID) && configured(process.env.SALESFORCE_CLIENT_SECRET),
    CALENDLY: configured(process.env.CALENDLY_CLIENT_ID) && configured(process.env.CALENDLY_CLIENT_SECRET),
    SLACK: configured(process.env.SLACK_CLIENT_ID) && configured(process.env.SLACK_CLIENT_SECRET),
  };
}

export async function startIntegrationOAuth(args: {
  tenantId: string;
  userId: string;
  provider: OAuthProvider;
  label?: string;
  config?: Record<string, unknown>;
  syncMode?: "IMPORT" | "EXPORT" | "BIDIRECTIONAL";
  purpose?: "DISCOUNTS";
  integrationId?: string;
}) {
  await assertPlanIntegrationAllowed(args.tenantId, args.provider);
  if (args.purpose && (args.provider !== "SHOPIFY" || !args.integrationId)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Discount authorization requires an existing Shopify connection.");
  }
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
    const redirectUri = await callbackUrl("google");
    const browserCookie = await createBoundState({ ...args, metadata, codeVerifier: verifier }, redirectUri);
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
      redirect_uri: redirectUri,
      response_type: "code",
      scope: scopes.join(" "),
      access_type: "offline",
      prompt: "consent select_account",
      include_granted_scopes: "true",
      state: browserCookie.state,
      code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    return { authorizationUrl: `${GOOGLE_AUTH}?${params.toString()}`, browserCookie };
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
  if (args.provider === IntegrationProvider.WOOCOMMERCE) {
    // The store sends its keys to our server, so the one-time state is the
    // only thing that ties the answer to this workspace.
    const storeUrl = normalizeStoreUrl(args.config?.shopDomain);
    await publicApiBase();
    metadata.shopDomain = storeUrl;
    metadata.config = { shopDomain: storeUrl };
    metadata.syncMode = "IMPORT";
    return { authorizationUrl: await wooAuthorizeUrl(storeUrl, await createState({ ...args, metadata })) };
  }
  if (args.provider === IntegrationProvider.CALENDLY || args.provider === IntegrationProvider.SLACK) {
    const slack = args.provider === IntegrationProvider.SLACK;
    const creds = appCredentials(slack ? "SLACK" : "CALENDLY");
    if (!slack) await publicApiBase();
    metadata.syncMode = slack ? "EXPORT" : "IMPORT";
    const redirectUri = await callbackUrl(slack ? "slack" : "calendly");
    // Calendly refuses a sign-in without PKCE.
    const verifier = slack ? undefined : crypto.randomBytes(48).toString("base64url");
    const browserCookie = await createBoundState({ ...args, metadata, codeVerifier: verifier }, redirectUri);
    const params = new URLSearchParams({
      client_id: creds.clientId, redirect_uri: redirectUri, state: browserCookie.state,
      ...(verifier
        ? { response_type: "code", code_challenge_method: "S256", code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url") }
        : { scope: "incoming-webhook" }),
    });
    return { authorizationUrl: `${slack ? "https://slack.com/oauth/v2/authorize" : "https://auth.calendly.com/oauth/authorize"}?${params.toString()}`, browserCookie };
  }
  if (args.provider === IntegrationProvider.PIPEDRIVE) {
    // Pipedrive takes the permissions from the app's own settings.
    const creds = appCredentials("PIPEDRIVE");
    const redirectUri = await callbackUrl("pipedrive");
    const browserCookie = await createBoundState({ ...args, metadata }, redirectUri);
    const params = new URLSearchParams({ client_id: creds.clientId, redirect_uri: redirectUri, state: browserCookie.state });
    return { authorizationUrl: `https://oauth.pipedrive.com/oauth/authorize?${params.toString()}`, browserCookie };
  }
  if (args.provider === IntegrationProvider.SALESFORCE) {
    const creds = appCredentials("SALESFORCE");
    const verifier = crypto.randomBytes(48).toString("base64url");
    const redirectUri = await callbackUrl("salesforce");
    const browserCookie = await createBoundState({ ...args, metadata, codeVerifier: verifier }, redirectUri);
    const params = new URLSearchParams({
      client_id: creds.clientId, redirect_uri: redirectUri, response_type: "code", scope: "api refresh_token", state: browserCookie.state,
      code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    });
    return { authorizationUrl: `https://login.salesforce.com/services/oauth2/authorize?${params.toString()}`, browserCookie };
  }
  if (args.provider === IntegrationProvider.SHOPIFY) {
    const creds = shopifyCredentials();
    let shopDomain = args.purpose === "DISCOUNTS" ? "" : normalizeShopDomain(
      typeof args.config?.shopDomain === "string" ? args.config.shopDomain : "",
    );
    if (args.purpose === "DISCOUNTS") {
      const actor = await prisma.user.findFirst({ where: { id: args.userId, tenantId: args.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
        select: { role: true, customRole: { select: { tenantId: true, permissions: true } } } });
      const required = [Permissions.INTEGRATION_MANAGE, Permissions.COMMERCE_MANAGE];
      if (!actor || required.some(permission => !RolePermissions[actor.role]?.includes(permission) || actor.customRole &&
        (actor.customRole.tenantId !== args.tenantId || !actor.customRole.permissions.includes(permission)))) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Current integration and commerce permissions are required to authorize discounts.");
      }
      const existing = args.integrationId ? await prisma.integration.findFirst({ where: { id: args.integrationId, tenantId: args.tenantId,
        provider: "SHOPIFY", authMethod: "OAUTH", status: "CONNECTED" }, select: { id: true, label: true, externalAccountLabel: true, config: true, secretId: true } }) : null;
      if (!existing?.externalAccountLabel) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Connect this Shopify store before authorizing discounts.");
      shopDomain = normalizeShopDomain(existing.externalAccountLabel);
      metadata.purpose = "DISCOUNTS";
      metadata.integrationId = existing.id;
      metadata.upgradeSecretId = existing.secretId;
      metadata.label = existing.label;
      metadata.config = existing.config && typeof existing.config === "object" && !Array.isArray(existing.config) ? existing.config as Record<string, unknown> : {};
    }
    metadata.shopDomain = shopDomain;
    metadata.config = { ...(metadata.config ?? {}), shopDomain };
    const redirectUri = await callbackUrl("shopify");
    const browserCookie = await createBoundState({ ...args, metadata }, redirectUri);
    const params = new URLSearchParams({
      client_id: creds.clientId,
      scope: args.purpose === "DISCOUNTS" ? "read_orders,read_products,write_discounts" : "read_orders,read_products",
      redirect_uri: redirectUri,
      state: browserCookie.state,
    });
    return {
      authorizationUrl: `https://${shopDomain}/admin/oauth/authorize?${params.toString()}`,
      browserCookie,
    };
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This connector does not use OAuth.");
}

async function consumeState(
  rawState: string,
  allowed: readonly IntegrationProvider[],
  browserNonce?: string,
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
  if (requiresBrowserBinding(row.provider) &&
      (!browserNonce || (row.metadata as OAuthMetadata | null)?.browserNonceHash !== hash(browserNonce))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Connector OAuth must finish in the browser that started it.");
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
  shopifyBinding?: { domain: string; proof: string };
  /** Kept as the whole credential instead of the token bundle. */
  rawSecret?: string;
  extraSecret?: Record<string, string>;
  /** Signing in to the same account again renews that connection. */
  sameAccount?: boolean;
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
    ...(args.shopifyBinding ? {
      shopDomain: args.shopifyBinding.domain, shopifyProof: args.shopifyBinding.proof,
    } : {}),
    ...args.extraSecret,
  };
  const save = async (tx: Prisma.TransactionClient) => {
    let previousId: string | undefined;
    {
      const user = await tx.user.findFirst({
        where: { id: args.state.userId, tenantId: args.state.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
        select: { role: true, customRole: { select: { tenantId: true, permissions: true } } },
      });
      const required = metadata.purpose === "DISCOUNTS" ? [Permissions.INTEGRATION_MANAGE, Permissions.COMMERCE_MANAGE] : [Permissions.INTEGRATION_MANAGE];
      if (!user || required.some(permission => !RolePermissions[user.role]?.includes(permission) || user.customRole &&
        (user.customRole.tenantId !== args.state.tenantId || !user.customRole.permissions.includes(permission)))) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Connector permissions have changed.");
      }
    }
    if (args.shopifyBinding) {
      const claim = {
        provider: IntegrationProvider.SHOPIFY,
        authMethod: "OAUTH",
        externalAccountLabel: args.shopifyBinding.domain,
      };
      const otherTenant = await tx.integration.findFirst({
        where: { ...claim, tenantId: { not: args.state.tenantId } },
        select: { id: true },
      });
      if (otherTenant) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "This Shopify store is already connected.");
      }
      previousId = (await tx.integration.findFirst({
        where: { ...claim, tenantId: args.state.tenantId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      }))?.id;
      if (metadata.purpose === "DISCOUNTS") {
        const upgrade = await tx.integration.findFirst({ where: { ...claim, id: metadata.integrationId, tenantId: args.state.tenantId,
          status: "CONNECTED", secretId: metadata.upgradeSecretId }, select: { id: true } });
        if (!upgrade || upgrade.id !== previousId) throw new ApiError(ErrorCodes.CONFLICT, 409, "The Shopify connection changed during discount authorization. Start again.");
      }
    }
    if (args.sameAccount && args.externalAccountLabel) {
      previousId = (await tx.integration.findFirst({
        where: { tenantId: args.state.tenantId, provider: args.state.provider, authMethod: "OAUTH", externalAccountLabel: args.externalAccountLabel },
        orderBy: { createdAt: "asc" }, select: { id: true },
      }))?.id;
    }
    await assertIntegrationConnectionCapacity(tx, args.state.tenantId, args.state.provider, previousId);
    const secret = await tx.secretVaultEntry.create({
      data: {
        scope: SecretScope.CUSTOMER,
        tenantId: args.state.tenantId,
        provider: SecretProvider.CUSTOM,
        label: `${args.state.provider} OAuth`,
        ciphertext: encryptToken(args.rawSecret ?? JSON.stringify(secretPayload)),
        last4: args.accessToken.slice(-4),
        metadata: JSON.stringify({ kind: "INTEGRATION_OAUTH", provider: args.state.provider }),
        status: SecretStatus.ACTIVE,
        createdByUserId: args.state.userId,
      },
    });
    const data = {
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
      syncMode: args.shopifyBinding ? "IMPORT" : (metadata.syncMode ?? "BIDIRECTIONAL"),
      tokenExpiresAt: expiresAt,
      error: null,
      consecutiveFailures: 0,
      lastAuthenticatedAt: new Date(),
      nextSyncAt: new Date(),
      createdByUserId: args.state.userId,
    };
    return previousId
      ? tx.integration.update({ where: { id: previousId, tenantId: args.state.tenantId }, data })
      : tx.integration.create({ data });
  };
  if (!args.shopifyBinding) return prisma.$transaction(save);
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(save, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
      if (attempt === 2) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Shopify connection changed. Please reconnect.");
      }
    }
  }
}

export async function completeGoogleConnectorOAuth(args: { state: string; code: string; browserNonce: string }) {
  const state = await consumeState(args.state, [
    IntegrationProvider.GOOGLE_SHEETS,
    IntegrationProvider.GOOGLE_CALENDAR,
  ], args.browserNonce);
  const creds = googleCredentials();
  const verifier = state.codeVerifierEncrypted
    ? decryptTokenIfNeeded(state.codeVerifierEncrypted)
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
    headers: { authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(20_000) }).then((res) => res.json().catch(() => ({}))) as { email?: string };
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
    }).toString(), signal: AbortSignal.timeout(20_000) });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "HubSpot access token missing.");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : 1800,
  });
}

/** WooCommerce posts the store's new keys here after the owner approves. */
export async function completeWooConnection(args: { state: string; consumerKey: string; consumerSecret: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.WOOCOMMERCE]);
  const storeUrl = normalizeStoreUrl((state.metadata as OAuthMetadata).shopDomain);
  const webhookSecret = crypto.randomBytes(32).toString("hex");
  const integration = await saveOAuthIntegration({
    state, accessToken: webhookSecret, rawSecret: webhookSecret, externalAccountLabel: storeUrl.replace("https://", ""),
    extraConfig: { shopDomain: storeUrl }, sameAccount: true,
  });
  await setupWooWebhooks({ tenantId: state.tenantId, integrationId: integration.id, storeUrl, consumerKey: args.consumerKey, consumerSecret: args.consumerSecret, webhookSecret });
  return integration;
}

export async function completeCalendlyOAuth(args: { state: string; code: string; browserNonce: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.CALENDLY], args.browserNonce);
  const creds = appCredentials("CALENDLY");
  const verifier = state.codeVerifierEncrypted ? decryptTokenIfNeeded(state.codeVerifierEncrypted) : null;
  if (!verifier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The Calendly sign-in expired. Start again.");
  const token = await tokenJson(await fetch("https://auth.calendly.com/oauth/token", {
    method: "POST",
    redirect: "error",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code: args.code, redirect_uri: await callbackUrl("calendly"), client_id: creds.clientId, code_verifier: verifier }).toString(),
    signal: AbortSignal.timeout(20_000),
  }));
  const { access_token: accessToken, owner: user, organization } = token;
  if (typeof accessToken !== "string" || typeof user !== "string" || typeof organization !== "string") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Calendly did not return the account details.");
  }
  const signingKey = crypto.randomBytes(32).toString("hex");
  const integration = await saveOAuthIntegration({
    state, accessToken, refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : 7200,
    externalAccountLabel: user.split("/").pop(), extraSecret: { signingKey }, sameAccount: true,
  });
  await setupCalendlyWebhook({ tenantId: state.tenantId, integrationId: integration.id, accessToken, user, organization, signingKey });
  return integration;
}

export async function completeSlackOAuth(args: { state: string; code: string; browserNonce: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.SLACK], args.browserNonce);
  const creds = appCredentials("SLACK");
  const token = await tokenJson(await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: args.code, client_id: creds.clientId, client_secret: creds.clientSecret, redirect_uri: await callbackUrl("slack") }).toString(),
    signal: AbortSignal.timeout(20_000),
  }));
  const hook = token.incoming_webhook as { url?: unknown; channel?: unknown } | undefined;
  const team = token.team as { name?: unknown } | undefined;
  if (token.ok !== true || typeof hook?.url !== "string" || !hook.url.startsWith("https://hooks.slack.com/")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Slack did not return a channel to post to.");
  }
  // Only the channel's own address is kept; the bot token is not needed.
  return saveOAuthIntegration({
    state, accessToken: hook.url, rawSecret: hook.url, sameAccount: true,
    externalAccountLabel: [team?.name, hook.channel].filter((part) => typeof part === "string" && part).join(" · ") || "Slack",
    extraConfig: { events: [...DEFAULT_AUTOMATION_EVENTS] },
  });
}

export async function completePipedriveOAuth(args: { state: string; code: string; browserNonce: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.PIPEDRIVE], args.browserNonce);
  const creds = appCredentials("PIPEDRIVE");
  const token = await tokenJson(await fetch("https://oauth.pipedrive.com/oauth/token", {
    method: "POST",
    redirect: "error",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code: args.code, redirect_uri: await callbackUrl("pipedrive") }).toString(),
    signal: AbortSignal.timeout(20_000),
  }));
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Pipedrive access token missing.");
  const apiDomain = crmOrigin(token.api_domain, ".pipedrive.com", "Pipedrive");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : 3600,
    externalAccountLabel: new URL(apiDomain).hostname,
    extraConfig: { apiDomain },
    sameAccount: true,
  });
}

export async function completeSalesforceOAuth(args: { state: string; code: string; browserNonce: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.SALESFORCE], args.browserNonce);
  const creds = appCredentials("SALESFORCE");
  const verifier = state.codeVerifierEncrypted ? decryptTokenIfNeeded(state.codeVerifierEncrypted) : null;
  if (!verifier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Salesforce PKCE verifier is unavailable.");
  const token = await tokenJson(await fetch("https://login.salesforce.com/services/oauth2/token", {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code: args.code, client_id: creds.clientId, client_secret: creds.clientSecret,
      redirect_uri: await callbackUrl("salesforce"), code_verifier: verifier,
    }).toString(),
    signal: AbortSignal.timeout(20_000),
  }));
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Salesforce access token missing.");
  const apiDomain = crmOrigin(token.instance_url, ".salesforce.com", "Salesforce");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    // Salesforce does not say when a token ends; refresh it every hour.
    expiresIn: 3600,
    externalAccountLabel: new URL(apiDomain).hostname,
    extraConfig: { apiDomain },
    sameAccount: true,
  });
}

export async function completeZohoOAuth(args: { state: string; code: string }) {
  const state = await consumeState(args.state, [IntegrationProvider.ZOHO_CRM]);
  const creds = zohoCredentials();
  const metadata = state.metadata as OAuthMetadata;
  const accountsUrl = normalizeZohoAccountsUrl(metadata.accountsUrl);
  const response = await fetch(`${accountsUrl}/oauth/v2/token`, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: await callbackUrl("zoho"),
      code: args.code,
    }).toString(), signal: AbortSignal.timeout(20_000) });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Zoho access token missing.");
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in_sec === "number" ? token.expires_in_sec : 3600,
    extraConfig: {
      accountsUrl,
      apiDomain: resolveZohoCrmApiOrigin(
        typeof token.api_domain === "string" ? token.api_domain : undefined,
        accountsUrl,
      ),
    },
  });
}

export async function completeShopifyOAuth(args: { state: string; code: string; shop: string; browserNonce: string }) {
  const shop = normalizeShopDomain(args.shop);
  const state = await consumeState(args.state, [IntegrationProvider.SHOPIFY], args.browserNonce);
  const creds = shopifyCredentials();
  const metadata = state.metadata as OAuthMetadata;
  if (shop !== metadata.shopDomain) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Shopify shop does not match OAuth state.");
  }
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code: args.code,
      expiring: 1,
    }),
  });
  const token = await tokenJson(response);
  if (typeof token.access_token !== "string" || !token.access_token) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Shopify access token missing.");
  }
  if (typeof token.scope !== "string" || !token.scope.split(",").map((scope) => scope.trim()).includes("read_orders")) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Shopify did not grant read access to orders.");
  }
  if (metadata.purpose === "DISCOUNTS" && !token.scope.split(",").map(scope => scope.trim()).includes("write_discounts")) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Shopify did not grant permission to create discounts. The existing connection was preserved.");
  }
  return saveOAuthIntegration({
    state,
    accessToken: token.access_token,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : undefined,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : undefined,
    externalAccountLabel: shop,
    extraConfig: { shopDomain: shop, shopifyGrantedScopes: [...new Set((token.scope as string).split(",").map((scope) => scope.trim()).filter(Boolean))] },
    shopifyBinding: {
      domain: shop,
      proof: shopifyBindingProof(creds.clientSecret, state.tenantId, shop, token.access_token),
    },
  });
}

export function verifyShopifyOAuthHmac(
  query: Record<string, unknown>,
): boolean {
  const provided = typeof query.hmac === "string" ? query.hmac.toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(provided) || Object.values(query).some((value) => typeof value !== "string")) return false;
  const secret = shopifyCredentials().clientSecret;
  const message = Object.entries(query)
    .filter(([key]) => key !== "hmac")
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("&");
  const expected = crypto.createHmac("sha256", secret).update(message).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

export async function integrationOAuthRedirect(outcome: "success" | "error") {
  const base = (await getWebUrl()).replace(/\/+$/, "");
  return `${base}/dashboard/integrations?oauth=${outcome}`;
}
