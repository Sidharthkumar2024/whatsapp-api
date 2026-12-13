import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, smsSegments } from "@nexaflow/shared";
import { resolvePublicWebhookDestination } from "../lib/ssrfGuard";
import { parseFlowResponseJson, requestPublicUrl } from "./flow/flowHttp";
import { decryptToken, encryptToken, isEncryptedToken } from "../lib/tokenCrypto";
import { normalizeSmsRecipient } from "./smsRecipient";
import { currentSmsContext, smsConfigFingerprint } from "./smsAccess.service";
export { normalizeSmsRecipient } from "./smsRecipient";
export { smsSegments } from "@nexaflow/shared";

// =====================================================================
// SMS gateway — per-tenant provider config + send pipeline + log. Dispatch goes
// to the selected adapter. Existing provider presets remain JSON proxy configs;
// TWILIO_NATIVE is an explicit, separate fixed-endpoint integration.
// =====================================================================

export const SMS_PROVIDERS = ["GENERIC", "TWILIO", "MSG91", "TWILIO_NATIVE"] as const;
export type SmsProvider = (typeof SMS_PROVIDERS)[number];
const TWILIO_ORIGIN = "https://api.twilio.com";
const E164 = /^\+[1-9]\d{6,14}$/;
export const isNativeSmsRecipient = (value: string): boolean => E164.test(value);

export interface SmsConfigPublic {
  provider: string;
  senderId: string | null;
  baseUrl: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  hasApiSecret: boolean;
}

interface SmsConfigRow {
  provider: string;
  senderId: string | null;
  apiKey: string | null;
  apiSecret: string | null;
  baseUrl: string | null;
  enabled: boolean;
}

/** Mask secrets — never return apiKey/apiSecret to the client. */
export function toPublicConfig(row: SmsConfigRow | null): SmsConfigPublic {
  return {
    provider: row?.provider ?? "GENERIC",
    senderId: row?.senderId ?? null,
    baseUrl: row?.baseUrl ?? null,
    enabled: row?.enabled ?? false,
    hasApiKey: Boolean(row?.apiKey),
    hasApiSecret: Boolean(row?.apiSecret),
  };
}

export async function getConfig(tenantId: string): Promise<SmsConfigPublic> {
  const row = await prisma.smsConfig.findUnique({ where: { tenantId } });
  return toPublicConfig(row);
}

export interface SmsConfigInput {
  provider?: SmsProvider;
  senderId?: string | null;
  apiKey?: string | null;
  apiSecret?: string | null;
  baseUrl?: string | null;
  enabled?: boolean;
}

export async function upsertConfig(tenantId: string, input: SmsConfigInput): Promise<SmsConfigPublic> {
  const existing = await prisma.smsConfig.findUnique({ where: { tenantId } });
  const provider = input.provider ?? (existing?.provider === "TWILIO_NATIVE" ? "TWILIO_NATIVE" : "GENERIC");
  const native = provider === "TWILIO_NATIVE";
  const replacingProxy = native && existing?.provider !== "TWILIO_NATIVE";
  if (native && input.baseUrl?.trim()) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Twilio native uses its fixed official endpoint. Remove the gateway URL or choose a JSON proxy provider.");
  const baseUrl = native ? TWILIO_ORIGIN : input.baseUrl?.trim() || null;
  if (!native && baseUrl) await resolvePublicWebhookDestination(baseUrl, { allowHttp: true });
  if (native && input.enabled && existing?.provider !== "TWILIO_NATIVE" && (!input.apiKey?.trim() || !input.apiSecret?.trim())) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the Twilio Account SID and Auth Token when switching to Twilio native.");
  const seal = (value: string | null | undefined) => {
    if (!value) return undefined;
    readSmsSecret(value); // Verify an existing envelope; never double-encrypt it.
    return isEncryptedToken(value) ? value : encryptToken(value);
  };
  const apiKey = seal(input.apiKey || (replacingProxy ? null : existing?.apiKey));
  const apiSecret = seal(input.apiSecret || (replacingProxy ? null : existing?.apiSecret));
  const data = {
    provider,
    senderId: input.senderId?.trim() || null,
    baseUrl,
    enabled: input.enabled ?? false,
    // Blank native edits retain its envelopes; an explicit proxy-to-native
    // switch never promotes old proxy credentials into the new adapter.
    ...(apiKey ? { apiKey } : replacingProxy ? { apiKey: null } : {}),
    ...(apiSecret ? { apiSecret } : replacingProxy ? { apiSecret: null } : {}),
  };
  if (native && data.enabled) twilioCredentials({ ...data, apiKey: apiKey ?? null, apiSecret: apiSecret ?? null });
  const row = await prisma.smsConfig.upsert({
    where: { tenantId },
    create: { tenantId, ...data },
    update: data,
  });
  return toPublicConfig(row);
}

function readSmsSecret(value: string | null): string | null {
  if (!value) return null;
  try {
    if (/^v\d+:/.test(value) && !isEncryptedToken(value)) throw new Error("Unsupported envelope");
    return isEncryptedToken(value) ? decryptToken(value) : value;
  } catch { throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Saved SMS credentials could not be read. Save the gateway credentials again."); }
}

function twilioCredentials(config: SmsConfigRow) {
  const accountSid = readSmsSecret(config.apiKey), authToken = readSmsSecret(config.apiSecret);
  if (!accountSid || !/^AC[0-9a-fA-F]{32}$/.test(accountSid) || !authToken?.trim() || !config.senderId || !E164.test(config.senderId)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Twilio native requires a valid Account SID, saved Auth Token and an SMS-capable Twilio From number in +country-code format.");
  return { accountSid, authToken, from: config.senderId };
}

async function dispatchTwilioNative(config: SmsConfigRow, to: string, body: string, beforeSend?: () => Promise<void>): Promise<SmsGatewayResult> {
  let started = false;
  try {
    const credentials = twilioCredentials(config);
    if (!isNativeSmsRecipient(to) || !body.trim() || body.length > 1600) return { status: "FAILED", providerMessageId: null, error: "Twilio native needs an international recipient beginning with + and a message up to 1,600 characters." };
    const response = await requestPublicUrl(`${TWILIO_ORIGIN}/2010-04-01/Accounts/${credentials.accountSid}/Messages.json`, {
      method: "POST", httpsOnly: true,
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${credentials.accountSid}:${credentials.authToken}`).toString("base64")}` },
      body: new URLSearchParams({ To: to, From: credentials.from, Body: body }).toString(),
      signal: AbortSignal.timeout(8_000), maxResponseBytes: 64 * 1024,
      beforeRequest: async () => { await beforeSend?.(); started = true; },
    });
    if (response.status < 200 || response.status >= 300) return { status: response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status) ? "FAILED" : "UNKNOWN", providerMessageId: null, error: "Twilio did not confirm message acceptance. Check the Twilio console before another attempt." };
    const value = parseFlowResponseJson(response.body);
    const receipt = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const sid = typeof receipt.sid === "string" && /^SM[0-9a-fA-F]{32}$/.test(receipt.sid) ? receipt.sid : null;
    if (response.status !== 201 || !sid || receipt.account_sid !== credentials.accountSid || receipt.from !== credentials.from || receipt.to !== to || receipt.body !== body || receipt.direction !== "outbound-api") return { status: "UNKNOWN", providerMessageId: null, error: "Twilio's receipt could not be matched to this request. Check the Twilio console before another attempt." };
    if (["failed", "undelivered", "canceled"].includes(String(receipt.status))) return { status: "FAILED", providerMessageId: sid, error: "Twilio reports that this message was rejected or stopped. Review the Twilio console." };
    if (!["queued", "accepted", "sending", "sent", "delivered"].includes(String(receipt.status)) || receipt.error_code != null) return { status: "UNKNOWN", providerMessageId: sid, error: "Twilio returned an unconfirmed message outcome. Check its console before another attempt." };
    return { status: "SENT", providerMessageId: sid, error: null };
  } catch {
    return { status: started ? "UNKNOWN" : "FAILED", providerMessageId: null, error: started ? "Twilio acceptance could not be confirmed. Check its console before another attempt." : "Twilio native setup or the final send check is unavailable. Review the saved sender, credentials and operator access." };
  }
}

export interface SmsGatewayResult { status: "SENT" | "FAILED" | "UNKNOWN"; providerMessageId: string | null; error: string | null }
/** Gateway acceptance is not handset delivery. An uncertain write is never retried automatically. */
export async function dispatchToGateway(
  config: SmsConfigRow,
  to: string,
  body: string,
  beforeSend?: () => Promise<void>,
): Promise<SmsGatewayResult> {
  if (config.provider === "TWILIO_NATIVE") return dispatchTwilioNative(config, to, body, beforeSend);
  if (!config.baseUrl) return { status: "FAILED", providerMessageId: null, error: "No SMS gateway URL configured." };
  let started = false;
  try {
    const apiKey = readSmsSecret(config.apiKey);
    readSmsSecret(config.apiSecret);
    const res = await requestPublicUrl(config.baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ to, message: body, sender: config.senderId, apiKey }),
    signal: AbortSignal.timeout(8_000),
    maxResponseBytes: 64 * 1024,
    beforeRequest: async () => { await beforeSend?.(); started = true; },
  });
    if (res.status < 200 || res.status >= 300) return { status: res.status >= 400 && res.status < 500 && res.status !== 408 ? "FAILED" : "UNKNOWN", providerMessageId: null, error: `Gateway responded HTTP ${res.status}. ${res.status >= 500 ? "Check the provider before another attempt." : "Review the gateway configuration."}` };
    const result = parseFlowResponseJson(res.body);
    const candidate = result && typeof result === "object" ? result as Record<string, unknown> : {};
    const responseStatus = typeof candidate.status === "string" ? candidate.status.toLowerCase() : "";
    if (candidate.success === false || candidate.error || ["failed", "rejected", "error", "undelivered"].includes(responseStatus)) return { status: "FAILED", providerMessageId: null, error: "The SMS gateway rejected the message." };
    const rawId = candidate.id ?? candidate.messageId ?? candidate.sid;
    const providerMessageId = typeof rawId === "string" && rawId.length > 0 && rawId.length <= 256 ? rawId : null;
    if (providerMessageId || candidate.success === true || ["accepted", "queued", "sent"].includes(responseStatus)) return { status: "SENT", providerMessageId, error: null };
    return { status: "UNKNOWN", providerMessageId: null, error: "The gateway did not confirm acceptance. Check the provider before another attempt." };
  } catch (error) {
    return { status: started ? "UNKNOWN" : "FAILED", providerMessageId: null, error: started ? "SMS acceptance could not be confirmed. Check the provider before another attempt." : error instanceof Error ? error.message : "The SMS request was stopped before sending." };
  }
}

export interface SendSmsInput {
  tenantId: string;
  to: string;
  body: string;
  requestedByUserId?: string;
  requestKey?: string;
  contactId?: string;
}

export async function sendSms(input: SendSmsInput) {
  const config = await prisma.smsConfig.findUnique({ where: { tenantId: input.tenantId } });
  if (!config || !config.enabled) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "SMS gateway is not configured or is disabled.");
  }
  const to = normalizeSmsRecipient(input.to);
  if (!to) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid recipient phone number.");
  }
  if (!input.body?.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Message body is required.");
  }
  const segments = smsSegments(input.body);

  if (input.requestKey) {
    const prior = await prisma.smsMessage.findUnique({ where: { tenantId_requestKey: { tenantId: input.tenantId, requestKey: input.requestKey } } });
    if (prior) {
      if (prior.to !== to || prior.body !== input.body || prior.scheduledAt) throw new ApiError(ErrorCodes.CONFLICT, 409, "This SMS request ID was already used for different content.");
      return prior;
    }
  }
  if (config.provider === "TWILIO_NATIVE") {
    twilioCredentials(config);
    if (!isNativeSmsRecipient(to)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Twilio native recipients must include + and their international country code.");
  }
  let row;
  try { row = await prisma.smsMessage.create({
    data: {
      tenantId: input.tenantId,
      to,
      body: input.body,
      segments,
      status: "SENDING",
      claimedAt: new Date(),
      requestedByUserId: input.requestedByUserId ?? null,
      requestKey: input.requestKey ?? null,
      contactId: input.contactId ?? null,
      provider: config.provider,
    },
  }); } catch (error) {
    if (input.requestKey && error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const prior = await prisma.smsMessage.findUnique({ where: { tenantId_requestKey: { tenantId: input.tenantId, requestKey: input.requestKey } } });
      if (prior && prior.to === to && prior.body === input.body && !prior.scheduledAt) return prior;
    }
    throw error;
  }
  const configFingerprint = smsConfigFingerprint(config);
  const result = await dispatchToGateway(config, to, input.body, async () => {
    const claim = await prisma.smsMessage.findFirst({ where: { id: row.id, tenantId: input.tenantId, status: "SENDING" }, select: { id: true } });
    if (!claim || smsConfigFingerprint(await currentSmsContext(row)) !== configFingerprint) throw new ApiError(ErrorCodes.CONFLICT, 409, "The SMS recipient, gateway, operator or send claim changed before dispatch.");
  });
  const changed = await prisma.smsMessage.updateMany({ where: { id: row.id, tenantId: input.tenantId, status: "SENDING" }, data: result });
  if (changed.count !== 1) return prisma.smsMessage.findFirstOrThrow({ where: { id: row.id, tenantId: input.tenantId } });
  return { ...row, ...result };
}

export async function listMessages(tenantId: string, limit = 50) {
  return prisma.smsMessage.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: Math.min(limit, 200),
  });
}

const BROADCAST_CAP = 500;

export interface BroadcastResult {
  total: number;
  sent: number;
  failed: number;
}

/**
 * Send an SMS to every (non-opted-out) contact in a segment. Loads the gateway
 * config once, then dispatches + logs per recipient. Capped at BROADCAST_CAP.
 */
export async function broadcastToSegment(
  tenantId: string,
  segmentId: string,
  body: string,
  requestedByUserId?: string,
): Promise<BroadcastResult> {
  if (!body?.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Message body is required.");
  }
  const segment = await prisma.segment.findFirst({ where: { id: segmentId, tenantId } });
  if (!segment) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Segment not found.");
  }
  const config = await prisma.smsConfig.findUnique({ where: { tenantId } });
  if (!config || !config.enabled) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "SMS gateway is not configured or is disabled.");
  }

  const where: { tenantId: string; optedOut: boolean; source?: { in: string[] } } = {
    tenantId,
    optedOut: false,
  };
  if (segment.sources.length > 0) where.source = { in: segment.sources };
  const contacts = await prisma.contact.findMany({
    where,
    select: { id: true, phoneNumber: true },
    take: BROADCAST_CAP,
  });

  let sent = 0;
  let failed = 0;
  for (const c of contacts) {
    const to = normalizeSmsRecipient(c.phoneNumber);
    if (!to) {
      failed += 1;
      continue;
    }
    try {
      const message = await sendSms({ tenantId, to, body, contactId: c.id, requestedByUserId });
      if (message.status === "SENT") sent += 1;
      else failed += 1;
    } catch { failed += 1; }
  }
  return { total: contacts.length, sent, failed };
}
