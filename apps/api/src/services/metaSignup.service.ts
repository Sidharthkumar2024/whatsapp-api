import { randomInt } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  parseVerifiedMetaBusinessId,
  stampVerifiedMetaBusinessId,
} from "../lib/metaDirectBilling";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { verifyMetaWhatsAppPhone } from "./whatsapp/metaPhoneAccess";
import { findBusinessAppPhone, startBusinessApp } from "./businessAppNumber.service";
import { addNumber, resolveNumberCredentials } from "./wabaNumber.service";
import {
  getMetaAppCredentials,
  isConfiguredMetaCredential,
  isConfiguredMetaId,
} from "./platformSettings.service";
import {
  claimPrimaryWhatsAppNumber,
  rethrowWhatsAppConnectionError,
  WHATSAPP_WEBHOOK_SYNC_ERROR,
} from "./whatsappConfig.service";

// Meta Embedded Signup orchestration (T-004).
//
// The browser submits the one-time Meta code and selected assets. The server
// exchanges the code, verifies the WABA owner and phone, stores the encrypted
// token, and subscribes our app to the WABA's webhook events.

const META_OAUTH_BASE =
  process.env.META_OAUTH_BASE_URL ?? `${META_GRAPH_BASE}/oauth`;

export interface ExchangeInput {
  /** Short-lived code from the FB.login Embedded Signup popup. */
  code: string;
  /** Optional portfolio ID reported by Meta's popup. Graph remains authoritative. */
  businessId?: string;
  /** WhatsApp Business Account id selected during signup. */
  wabaId: string;
  /** Phone number id selected during signup. Meta may leave it out for a Business app number. */
  phoneNumberId?: string;
  /** The customer kept this number in the WhatsApp Business app. Confirmed with Meta before use. */
  businessApp?: boolean;
  /** Redirect URI used to mint the code. Must match the FB app config. */
  redirectUri?: string;
}

export interface ExchangeResult {
  tenantId: string;
  metaBusinessId: string;
  wabaId: string;
  phoneNumberId: string;
  accessTokenPreview: string; // masked
  /** ISO timestamp when the token expires, or null for never-expires. */
  tokenExpiresAt: string | null;
  webhookSubscribed: boolean;
  /** True when the number stays in the WhatsApp Business app and needs no PIN registration. */
  onBusinessApp: boolean;
  registration: RegistrationOutcome;
  /** Why registration did not finish, in words the customer can act on. */
  registrationMessage?: string;
}

/** needs_pin: the number already has a two-step PIN that only its owner knows. */
export type RegistrationOutcome = "registered" | "needs_pin" | "retry";

interface OAuthTokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  error?: { message?: string; type?: string };
}

interface SubscribeResponse {
  success?: boolean;
}

function tokenPreview(token: string): string {
  if (token.length <= 12) return `${token.slice(0, 3)}…`;
  return `${token.slice(0, 6)}…${token.slice(-4)}`;
}

export async function getEmbeddedSignupConfig(): Promise<{
  appId: string;
  configId: string;
} | null> {
  const { appId, appSecret, configId } = await getMetaAppCredentials();
  if (
    !isConfiguredMetaId(appId) ||
    !isConfiguredMetaCredential(appSecret) ||
    !isConfiguredMetaId(configId)
  ) {
    return null;
  }
  return { appId, configId };
}

async function requireMetaAppCreds(): Promise<{ appId: string; appSecret: string }> {
  const { appId, appSecret } = await getMetaAppCredentials();
  if (
    !isConfiguredMetaId(appId) || !isConfiguredMetaCredential(appSecret)
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Meta Embedded Signup is not configured. Set the Meta App ID + App Secret in Platform Settings (or META_APP_ID / META_APP_SECRET env).",
    );
  }
  return { appId, appSecret };
}

/**
 * Exchange the Embedded Signup code for a long-lived access token.
 * Documented at developers.facebook.com/docs/whatsapp/embedded-signup.
 *
 * Returns both the token and the absolute expiry (when Meta sends an
 * `expires_in`). System User tokens with the never-expires flag return
 * undefined expiresAt; we use that to skip the warn worker for them.
 */
export async function exchangeMetaCodeForToken(args: {
  code: string;
  redirectUri?: string;
}): Promise<{ accessToken: string; expiresAt: Date | null }> {
  const { appId, appSecret } = await requireMetaAppCreds();
  const params = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    code: args.code,
  });
  if (args.redirectUri) params.set("redirect_uri", args.redirectUri);

  const res = await fetch(
    `${META_OAUTH_BASE}/access_token?${params.toString()}`,
    { method: "GET", signal: AbortSignal.timeout(10000) },
  );
  const data = (await res.json().catch(() => null)) as OAuthTokenResponse | null;
  if (!res.ok || !data?.access_token) {
    const msg = data?.error?.message ?? `Meta OAuth exchange failed (${res.status})`;
    throw new ApiError(ErrorCodes.BAD_REQUEST, res.status || 502, msg);
  }
  const expiresAt =
    typeof data.expires_in === "number" && data.expires_in > 0
      ? new Date(Date.now() + data.expires_in * 1000)
      : null;
  return { accessToken: data.access_token, expiresAt };
}

/**
 * Subscribe our app to the WABA so inbound messages flow into
 * /webhooks/whatsapp. This is the call that closes the onboarding loop
 * — without it, Meta delivers nothing.
 */
export async function subscribeWabaToApp(args: {
  wabaId: string;
  accessToken: string;
}): Promise<boolean> {
  // Subscribing is idempotent. One retry covers a brief Meta failure that would
  // otherwise leave a connected number without incoming messages.
  return await subscribeOnce(args) || subscribeOnce(args);
}

async function subscribeOnce(args: { wabaId: string; accessToken: string }): Promise<boolean> {
  try {
    const res = await fetch(
      `${META_GRAPH_BASE}/${encodeURIComponent(args.wabaId)}/subscribed_apps`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${args.accessToken}` },
        signal: AbortSignal.timeout(10000),
      },
    );
    const data = (await res.json().catch(() => null)) as SubscribeResponse | null;
    return res.ok && data?.success === true;
  } catch {
    return false;
  }
}

type ChosenPhone = ExchangeInput & { phoneNumberId: string };

/** Fills in the phone for a Business app number and checks Meta agrees that it is one. */
async function choosePhone(input: ExchangeInput, accessToken: string): Promise<{ input: ChosenPhone; onBusinessApp: boolean }> {
  if (input.businessApp) {
    const found = await findBusinessAppPhone({ wabaId: input.wabaId, accessToken, phoneNumberId: input.phoneNumberId });
    return { input: { ...input, phoneNumberId: found.phoneNumberId }, onBusinessApp: found.onBusinessApp };
  }
  if (!input.phoneNumberId) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta did not return the phone number. Try again.");
  return { input: { ...input, phoneNumberId: input.phoneNumberId }, onBusinessApp: false };
}

async function verifyEmbeddedSignupAssets(input: ChosenPhone, accessToken: string) {
  const wabaUrl = `${META_GRAPH_BASE}/${encodeURIComponent(input.wabaId)}`;
  const headers = { Authorization: `Bearer ${accessToken}` };
  const response = await fetch(`${wabaUrl}?fields=id,owner_business_info`, {
    headers,
    signal: AbortSignal.timeout(10000),
  });
  const waba = (await response.json().catch(() => null)) as {
    id?: string;
    owner_business_info?: { id?: string; business_id?: string };
  } | null;
  const businessId = waba?.owner_business_info?.id ?? waba?.owner_business_info?.business_id;
  if (
    !response.ok ||
    waba?.id !== input.wabaId ||
    typeof businessId !== "string" ||
    !/^\d+$/.test(businessId) ||
    (input.businessId && input.businessId !== businessId)
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Meta could not verify the selected WhatsApp Business account and its owner.",
    );
  }

  const phone = await verifyMetaWhatsAppPhone({
    phoneNumberId: input.phoneNumberId,
    wabaId: input.wabaId,
    accessToken,
  });
  return { businessId, phone };
}

/**
 * Top-level orchestrator. Runs exchange → persist → subscribe.
 * Never returns the raw token; only its preview.
 */
export async function completeEmbeddedSignup(args: {
  tenantId: string;
  input: ExchangeInput;
  mode?: "connect" | "reconnect";
}): Promise<ExchangeResult> {
  const reconnecting = args.mode === "reconnect";
  const tenant = await prisma.tenant.findUnique({
    where: { id: args.tenantId },
    select: {
      id: true,
      wabaId: true,
      wabaPhoneNumber: true,
      wabaAccessToken: true,
      wabaDisplayPhoneNumber: true,
      metaBusinessId: true,
    },
  });
  if (!tenant) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
  }
  if (reconnecting && (tenant.wabaId !== args.input.wabaId || (args.input.phoneNumberId && tenant.wabaPhoneNumber !== args.input.phoneNumberId))) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Reconnect requires the same WhatsApp Business account and primary phone number saved in this account.",
    );
  }

  const { accessToken, expiresAt } = await exchangeMetaCodeForToken({
    code: args.input.code,
    redirectUri: args.input.redirectUri,
  });

  const { input, onBusinessApp } = await choosePhone(
    reconnecting ? { ...args.input, phoneNumberId: tenant.wabaPhoneNumber ?? undefined } : args.input, accessToken);
  const { businessId, phone } = await verifyEmbeddedSignupAssets(input, accessToken);
  const savedOwner = reconnecting ? parseVerifiedMetaBusinessId(tenant.metaBusinessId) : null;
  if (savedOwner && savedOwner !== businessId) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The verified Meta business owner changed. Check the account before reconnecting.");
  }

  const encryptedToken = encryptToken(accessToken);
  const credentials = {
    wabaAccessToken: encryptedToken,
    wabaTokenExpiresAt: expiresAt,
    wabaTokenExpiryWarnedAt: null,
    wabaLastSyncError: WHATSAPP_WEBHOOK_SYNC_ERROR,
  };
  try {
    await prisma.$transaction(async (tx) => {
      if (reconnecting) {
        // Match the connection read before the OAuth exchange. Changing the
        // token must not overwrite a replacement, rotation, or billing change.
        const { count } = await tx.tenant.updateMany({
          where: {
            id: args.tenantId,
            wabaId: tenant.wabaId,
            wabaPhoneNumber: tenant.wabaPhoneNumber,
            wabaAccessToken: tenant.wabaAccessToken,
            metaBusinessId: tenant.metaBusinessId,
          },
          data: credentials,
        });
        if (count !== 1) {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "The WhatsApp connection changed while reconnecting. Reload WhatsApp settings before retrying.");
        }
      }

      await claimPrimaryWhatsAppNumber(tx, {
        tenantId: args.tenantId,
        wabaId: args.input.wabaId,
        phoneNumberId: phone.id,
        displayPhoneNumber: reconnecting ? tenant.wabaDisplayPhoneNumber : phone.display_phone_number ?? null,
      });
      if (reconnecting) return;

      await tx.tenant.update({
        where: { id: args.tenantId },
        data: {
          ...credentials,
          metaBusinessId: stampVerifiedMetaBusinessId(businessId),
          wabaId: args.input.wabaId,
          wabaPhoneNumber: phone.id,
          wabaDisplayPhoneNumber: phone.display_phone_number ?? null,
          wabaQualityRating: null,
          wabaMessagingLimitTier: null,
          wabaAccountStatus: null,
          wabaLastSyncedAt: null,
          wabaBusinessName: phone.verified_name ?? null,
          wabaBusinessVertical: null,
          wabaBusinessAbout: null,
          wabaBusinessProfileSyncedAt: null,
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    rethrowWhatsAppConnectionError(error);
  }

  // Keep the verified connection when Meta's subscription fails. The operator
  // can retry with the saved token rather than rerunning the single-use code.
  const subscribed = await subscribeWabaToApp({
    wabaId: args.input.wabaId,
    accessToken,
  });
  if (subscribed) {
    await prisma.tenant.updateMany({
      where: {
        id: args.tenantId,
        wabaId: args.input.wabaId,
        wabaPhoneNumber: phone.id,
        wabaAccessToken: encryptedToken,
        wabaLastSyncError: WHATSAPP_WEBHOOK_SYNC_ERROR,
      },
      data: { wabaLastSyncError: null },
    });
  }

  if (onBusinessApp) await startBusinessApp(args.tenantId, phone.id);
  const registration = await registerConnectedPhone({ phoneNumberId: phone.id, accessToken, onBusinessApp });

  // Best-effort business profile sync. Failure here doesn't undo the
  // onboarding — operator can refresh manually from /whatsapp-settings.
  if (!reconnecting) {
    void syncWhatsAppBusinessProfile({ tenantId: args.tenantId }).catch((err) => {
      console.warn("[meta-signup] business profile sync failed (non-fatal):", (err as Error).message);
    });
  }

  return {
    tenantId: args.tenantId,
    metaBusinessId: businessId,
    wabaId: args.input.wabaId,
    phoneNumberId: input.phoneNumberId,
    accessTokenPreview: tokenPreview(accessToken),
    tokenExpiresAt: expiresAt ? expiresAt.toISOString() : null,
    webhookSubscribed: subscribed,
    onBusinessApp,
    ...registration,
  };
}

/** Connect or refresh an extra number without replacing the workspace's primary. */
export async function completeSecondaryEmbeddedSignup(args: { tenantId: string; input: ExchangeInput; numberId?: string }) {
  const { tenantId, numberId } = args;
  const saved = numberId ? await prisma.wabaNumber.findFirst({ where: { id: numberId, tenantId, isPrimary: false } }) : null;
  if (numberId && !saved) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Extra WhatsApp number not found.");
  if (saved && ((args.input.phoneNumberId && saved.phoneNumberId !== args.input.phoneNumberId) || (saved.wabaId && saved.wabaId !== args.input.wabaId))) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Choose the saved WhatsApp account and phone number to refresh this connection.");
  }
  const { accessToken } = await exchangeMetaCodeForToken(args.input);
  const { input, onBusinessApp } = await choosePhone(saved ? { ...args.input, phoneNumberId: saved.phoneNumberId } : args.input, accessToken);
  const { phone } = await verifyEmbeddedSignupAssets(input, accessToken);
  let id: string;
  if (saved) {
    const { count } = await prisma.wabaNumber.updateMany({
      where: { id: saved.id, tenantId, isPrimary: false, phoneNumberId: saved.phoneNumberId, wabaId: saved.wabaId, accessToken: saved.accessToken },
      data: { accessToken: encryptToken(accessToken), wabaId: input.wabaId },
    });
    if (count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "The number changed while refreshing its connection. Reload and try again.");
    id = saved.id;
  } else {
    const added = await addNumber(tenantId, { phoneNumberId: phone.id, wabaId: input.wabaId, accessToken });
    id = added.id;
  }
  // Subscribe first: Meta sends the contacts and chats as webhooks.
  const webhookSubscribed = await subscribeWabaToApp({ wabaId: input.wabaId, accessToken });
  if (onBusinessApp) await startBusinessApp(tenantId, phone.id);
  const registration = await registerConnectedPhone({ phoneNumberId: phone.id, accessToken, onBusinessApp });
  return { id, phoneNumberId: phone.id, wabaId: input.wabaId, webhookSubscribed, onBusinessApp, ...registration };
}

export async function resubscribeNumberWebhook(tenantId: string, numberId: string) {
  const number = await prisma.wabaNumber.findFirst({ where: { id: numberId, tenantId, isPrimary: false }, select: { wabaId: true, phoneNumberId: true } });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Extra WhatsApp number not found.");
  const credentials = await resolveNumberCredentials(tenantId, numberId);
  if (!number.wabaId || !credentials?.accessToken || credentials.phoneNumberId !== number.phoneNumberId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Refresh this number's Meta connection first.");
  }
  return { subscribed: await subscribeWabaToApp({ wabaId: number.wabaId, accessToken: credentials.accessToken }) };
}

/**
 * Re-run the WABA → app subscription. Used as a recovery path when the
 * initial subscribe step failed during embedded signup.
 */
export async function resubscribeTenantWebhook(args: {
  tenantId: string;
}): Promise<{ subscribed: boolean }> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: args.tenantId },
    select: { wabaId: true, wabaAccessToken: true },
  });
  if (!tenant?.wabaId || !tenant.wabaAccessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp must be connected (WABA + access token) before re-subscribing.",
    );
  }
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp access token failed to decrypt.",
    );
  }
  const subscribed = await subscribeWabaToApp({
    wabaId: tenant.wabaId,
    accessToken,
  });
  await prisma.tenant.updateMany({
    where: { id: args.tenantId, wabaId: tenant.wabaId, wabaAccessToken: tenant.wabaAccessToken },
    data: { wabaLastSyncError: subscribed ? null : WHATSAPP_WEBHOOK_SYNC_ERROR },
  });
  return { subscribed };
}

async function getDirectMetaConnection(tenantId: string, expectedPhoneNumberId?: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { metaBusinessId: true, wabaId: true, wabaPhoneNumber: true, wabaAccessToken: true },
  });
  if (expectedPhoneNumberId && tenant?.wabaPhoneNumber !== expectedPhoneNumberId) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "The connected WhatsApp number changed. Reload WhatsApp settings before registering it.",
    );
  }
  const businessId = parseVerifiedMetaBusinessId(tenant?.metaBusinessId);
  if (!businessId || !tenant?.wabaId || !tenant.wabaPhoneNumber || !tenant.wabaAccessToken) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect a WhatsApp account through Meta first.");
  }
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect to Meta to refresh the WhatsApp access token.");
  }
  return { businessId, wabaId: tenant.wabaId, phoneNumberId: tenant.wabaPhoneNumber, accessToken };
}

export async function registerTenantWhatsAppPhone(
  tenantId: string,
  expectedPhoneNumberId: string,
  pin?: string,
): Promise<{ registered: true }> {
  return registerMetaPhone(await getDirectMetaConnection(tenantId, expectedPhoneNumberId), pin);
}

export async function registerSecondaryWhatsAppPhone(tenantId: string, numberId: string, pin?: string) {
  const number = await prisma.wabaNumber.findFirst({
    where: { id: numberId, tenantId, isPrimary: false, status: "ACTIVE" }, select: { phoneNumberId: true, wabaId: true },
  });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active extra WhatsApp number not found.");
  const credentials = await resolveNumberCredentials(tenantId, numberId);
  if (credentials?.status !== "ACTIVE" || !number.wabaId || !credentials.accessToken || credentials.phoneNumberId !== number.phoneNumberId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Refresh this number's Meta connection before registering it.");
  }
  await verifyMetaWhatsAppPhone({ phoneNumberId: credentials.phoneNumberId, wabaId: number.wabaId, accessToken: credentials.accessToken });
  return registerMetaPhone({ phoneNumberId: credentials.phoneNumberId, accessToken: credentials.accessToken }, pin);
}

// Meta Cloud API registration failures the customer can act on. Raw provider
// text is never returned.
const META_REGISTRATION_ERRORS: Record<string, string> = {
  "133005": "The two-step PIN does not match the one saved at Meta for this number. Enter the existing PIN, or reset it in WhatsApp Manager under Two-step verification.",
  "133006": "Meta has not verified this phone number yet. Finish the SMS or call code step in WhatsApp Manager, then register it here.",
  "133008": "Too many wrong PIN attempts. Meta has locked registration for now. Try again later with the correct PIN.",
  "133009": "The PIN was entered too quickly. Wait a few minutes, then try again.",
  "133015": "This number was recently deleted at Meta and the deletion is still finishing. Wait at least five minutes, then try again.",
  "133016": "Meta has limited registration attempts for this number. Wait before trying again; the limit can last up to 72 hours.",
};

const EXISTING_PIN_REQUIRED = "This number already has a two-step PIN. Enter that PIN to finish registration, or change it in WhatsApp Manager under Two-step verification.";

/**
 * Meta's onboarding requires the partner to register the phone after signup
 * (ADR-140). One attempt per connect: Meta allows 10 in 72 hours per number.
 * A failure never undoes the saved connection.
 */
async function registerConnectedPhone({ phoneNumberId, accessToken, onBusinessApp }: { phoneNumberId: string; accessToken: string; onBusinessApp: boolean }): Promise<{ registration: RegistrationOutcome; registrationMessage?: string }> {
  if (onBusinessApp) return { registration: "registered" };
  try {
    const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}?fields=id,status,is_on_biz_app`, {
      headers: { Authorization: `Bearer ${accessToken}` }, redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const phone = (await response.json().catch(() => null)) as { id?: string; status?: string; is_on_biz_app?: boolean } | null;
    // Never register blindly: a live number, or one still used in the Business
    // app, must not be moved by a status we could not read.
    if (!response.ok || phone?.id !== phoneNumberId) return { registration: "retry", registrationMessage: "Meta did not report this number's status, so it is not registered yet. Try registering it again." };
    if (phone.status?.toUpperCase() === "CONNECTED") return { registration: "registered" };
    if (phone.is_on_biz_app === true) return { registration: "retry", registrationMessage: "This number is in use in the WhatsApp Business app. Connect it again and choose to keep using the app." };
    await registerMetaPhone({ phoneNumberId, accessToken });
    return { registration: "registered" };
  } catch (error) {
    if (error instanceof ApiError) {
      return { registration: error.message === EXISTING_PIN_REQUIRED ? "needs_pin" : "retry", registrationMessage: error.message };
    }
    return { registration: "retry", registrationMessage: "Meta could not register this number yet. Try again shortly." };
  }
}

/**
 * Without a PIN a new random one is set. It is not stored or logged: the owner
 * can replace it any time from the number's two-step verification settings.
 */
async function registerMetaPhone({ phoneNumberId, accessToken }: { phoneNumberId: string; accessToken: string }, ownerPin?: string): Promise<{ registered: true }> {
  const pin = ownerPin ?? String(randomInt(0, 1_000_000)).padStart(6, "0");
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/register`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", pin }),
    redirect: "error",
    // Meta can take well over ten seconds to register a number.
    signal: AbortSignal.timeout(45_000),
  }).catch(() => null);
  const result = (await response?.json().catch(() => null)) as { success?: boolean | string; error?: { code?: number | string } } | null | undefined;
  if (!ownerPin && response && !response.ok && String(result?.error?.code) === "133005") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, EXISTING_PIN_REQUIRED);
  }
  const reason = response && !response.ok ? META_REGISTRATION_ERRORS[String(result?.error?.code)] : undefined;
  if (reason) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, reason);
  if (!response || response.status >= 500) {
    // Meta may have finished even though its answer was lost, so ask before
    // telling the owner to spend another of the few allowed attempts.
    if (await isPhoneConnected(phoneNumberId, accessToken)) return { registered: true };
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      "Meta phone registration is unavailable. Try again shortly.",
    );
  }
  if (response.status === 429) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Meta has limited registration attempts. Try again later.");
  }
  if (!response.ok || (result?.success !== true && result?.success !== "true")) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Meta could not register this phone. Check the two-step verification PIN and the phone's status in WhatsApp Manager.",
    );
  }
  return { registered: true };
}

async function isPhoneConnected(phoneNumberId: string, accessToken: string): Promise<boolean> {
  try {
    const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}?fields=id,status`, {
      headers: { Authorization: `Bearer ${accessToken}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const phone = (await response.json()) as { id?: string; status?: string } | null;
    return response.ok && phone?.id === phoneNumberId && phone.status?.toUpperCase() === "CONNECTED";
  } catch {
    return false;
  }
}

const META_BILLING_ERROR_CODES = new Set(["141006", "131042"]);

export type MetaBillingCheck =
  | { status: "action_required"; errorCode: string }
  | { status: "available" | "unknown" };

export async function recheckTenantMetaBilling(tenantId: string): Promise<MetaBillingCheck> {
  const { wabaId, businessId, phoneNumberId, accessToken } = await getDirectMetaConnection(tenantId);
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(wabaId)}?fields=id,health_status`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response) return { status: "unknown" };
  const result = (await response.json().catch(() => null)) as {
    id?: string;
    error?: { code?: number | string };
    health_status?: {
      can_send_message?: string;
      entities?: Array<{
        id?: string;
        entity_type?: string;
        errors?: Array<{ error_code?: number | string }>;
      }>;
    };
  } | null;
  if (!response.ok) {
    const errorCode = String(result?.error?.code);
    return META_BILLING_ERROR_CODES.has(errorCode)
      ? { status: "action_required", errorCode }
      : { status: "unknown" };
  }
  const health = result?.health_status;
  if (result?.id !== wabaId || !health) return { status: "unknown" };
  const connectedEntities = new Map([
    ["WABA", wabaId],
    ["BUSINESS", businessId],
    ["PHONE_NUMBER", phoneNumberId],
  ]);
  if (Array.isArray(health.entities)) {
    for (const entity of health.entities) {
      if (
        !entity?.id ||
        entity.id !== connectedEntities.get(entity.entity_type ?? "") ||
        !Array.isArray(entity.errors)
      ) continue;
      const paymentError = entity.errors.find((item) => META_BILLING_ERROR_CODES.has(String(item?.error_code)));
      if (paymentError) return { status: "action_required", errorCode: String(paymentError.error_code) };
    }
  }
  return { status: health.can_send_message === "AVAILABLE" ? "available" : "unknown" };
}

// ----------------------------------------------------------------------------
// Business profile sync (T-004 follow-up). Meta exposes two profile shapes:
//   - /<waba_id>?fields=name → WABA-level
//   - /<phone_number_id>/whatsapp_business_profile?fields=about,vertical,description
//
// We pull both, prefer the phone-number profile values when populated,
// and persist a flat name/vertical/about on the tenant row.
//
// Failure is non-fatal: this runs at the tail of completeEmbeddedSignup,
// so a transient Meta hiccup doesn't undo a successful onboarding. The
// manual sync endpoint surfaces the error to the operator.
// ----------------------------------------------------------------------------

interface PhoneProfileFields {
  about?: string;
  verified_name?: string;
  vertical?: string;
  description?: string;
}
interface PhoneProfileResponse {
  data?: PhoneProfileFields[];
  error?: { message?: string };
}
interface WabaProfileResponse {
  name?: string;
  vertical?: string;
  timezone_offset_min?: number;
  error?: { message?: string };
}

export interface BusinessProfileResult {
  name: string | null;
  vertical: string | null;
  about: string | null;
  syncedAt: string;
}

async function fetchPhoneProfile(args: {
  phoneNumberId: string;
  accessToken: string;
}): Promise<PhoneProfileFields | null> {
  const fields = encodeURIComponent("about,vertical,description");
  const res = await fetch(
    `${META_GRAPH_BASE}/${encodeURIComponent(args.phoneNumberId)}/whatsapp_business_profile?fields=${fields}`,
    { headers: { Authorization: `Bearer ${args.accessToken}` }, signal: AbortSignal.timeout(20_000) },
  );
  const data = (await res.json().catch(() => ({}))) as PhoneProfileResponse;
  if (!res.ok) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      res.status || 502,
      data.error?.message ?? `WhatsApp business profile fetch failed (${res.status})`,
    );
  }
  return data.data?.[0] ?? null;
}

async function fetchWabaProfile(args: {
  wabaId: string;
  accessToken: string;
}): Promise<WabaProfileResponse | null> {
  const fields = encodeURIComponent("name");
  const res = await fetch(
    `${META_GRAPH_BASE}/${encodeURIComponent(args.wabaId)}?fields=${fields}`,
    { headers: { Authorization: `Bearer ${args.accessToken}` }, signal: AbortSignal.timeout(20_000) },
  );
  const data = (await res.json().catch(() => ({}))) as WabaProfileResponse;
  if (!res.ok) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      res.status || 502,
      data.error?.message ?? `WABA profile fetch failed (${res.status})`,
    );
  }
  return data;
}

/**
 * Pull both the phone-number profile and the WABA profile from Meta, merge
 * (phone fields take precedence), and persist to the tenant row.
 *
 * Caller must already hold an authenticated context (a route layer with
 * WABA_CONFIGURE permission). The tenant must have wabaId + wabaPhoneNumber
 * + a decryptable wabaAccessToken on record.
 */
export async function syncWhatsAppBusinessProfile(args: {
  tenantId: string;
}): Promise<BusinessProfileResult> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: args.tenantId },
    select: {
      wabaId: true,
      wabaPhoneNumber: true,
      wabaAccessToken: true,
      wabaBusinessName: true,
    },
  });
  if (!tenant?.wabaId || !tenant.wabaPhoneNumber || !tenant.wabaAccessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp must be connected (WABA + phone + access token) before syncing the business profile.",
    );
  }

  const { decryptTokenIfNeeded } = await import("../lib/tokenCrypto");
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp access token failed to decrypt.",
    );
  }

  const [phoneProfile, wabaProfile] = await Promise.all([
    fetchPhoneProfile({
      phoneNumberId: tenant.wabaPhoneNumber,
      accessToken,
    }),
    fetchWabaProfile({ wabaId: tenant.wabaId, accessToken }),
  ]);

  const name =
    phoneProfile?.verified_name?.trim() ||
    tenant.wabaBusinessName?.trim() ||
    wabaProfile?.name?.trim() ||
    null;
  const vertical =
    phoneProfile?.vertical?.trim() || wabaProfile?.vertical?.trim() || null;
  const about =
    phoneProfile?.about?.trim() ||
    phoneProfile?.description?.trim() ||
    null;
  const syncedAt = new Date();

  await prisma.tenant.update({
    where: {
      id: args.tenantId,
      wabaId: tenant.wabaId,
      wabaPhoneNumber: tenant.wabaPhoneNumber,
      wabaAccessToken: tenant.wabaAccessToken,
    },
    data: {
      wabaBusinessName: name,
      wabaBusinessVertical: vertical,
      wabaBusinessAbout: about,
      wabaBusinessProfileSyncedAt: syncedAt,
    },
  });

  return {
    name,
    vertical,
    about,
    syncedAt: syncedAt.toISOString(),
  };
}

/** Push about/vertical to Meta then re-sync (business profile manager). */
export async function updateWhatsAppBusinessProfile(args: {
  tenantId: string;
  about?: string;
  vertical?: string;
}): Promise<BusinessProfileResult> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: args.tenantId },
    select: { wabaPhoneNumber: true, wabaAccessToken: true },
  });
  if (!tenant?.wabaPhoneNumber || !tenant?.wabaAccessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "WhatsApp must be connected before updating the business profile.",
    );
  }
  const { decryptTokenIfNeeded } = await import("../lib/tokenCrypto");
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Access token failed to decrypt.");
  }

  const body: Record<string, string> = { messaging_product: "whatsapp" };
  if (args.about !== undefined) body.about = args.about.slice(0, 512);
  if (args.vertical !== undefined) body.vertical = args.vertical.slice(0, 80);

  const res = await fetch(
    `${META_GRAPH_BASE}/${encodeURIComponent(tenant.wabaPhoneNumber)}/whatsapp_business_profile`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) },
  );
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      res.status || 502,
      data.error?.message ?? `Meta profile update failed (${res.status})`,
    );
  }

  return syncWhatsAppBusinessProfile({ tenantId: args.tenantId });
}
