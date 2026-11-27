import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { resolvePublicWebhookDestination } from "../lib/ssrfGuard";
import { parseFlowResponseJson, requestPublicUrl } from "./flow/flowHttp";

// =====================================================================
// SMS gateway — per-tenant provider config + send pipeline + log. Dispatch goes
// to a generic HTTP gateway (configurable URL); provider presets (Twilio/MSG91)
// share the generic POST shape for now. smsSegments / normalizeSmsRecipient are
// pure + unit-tested.
// =====================================================================

export const SMS_PROVIDERS = ["GENERIC", "TWILIO", "MSG91"] as const;
export type SmsProvider = (typeof SMS_PROVIDERS)[number];

// GSM-7 basic + common extension chars; anything outside → UCS-2 (unicode) SMS.
const GSM7 =
  /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà€[\]{}\\^|~]*$/;

/** Pure: number of SMS segments a body needs (GSM-7 160/153, UCS-2 70/67). */
export function smsSegments(body: string): number {
  if (!body) return 0;
  const unicode = !GSM7.test(body);
  const len = body.length;
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return len <= single ? 1 : Math.ceil(len / multi);
}

/** Pure: normalize a recipient to digits (keeping a leading +); null if too short. */
export function normalizeSmsRecipient(raw: string): string | null {
  const t = (raw || "").trim();
  const digits = t.replace(/[^0-9]/g, "");
  if (digits.length < 7) return null;
  return t.startsWith("+") ? `+${digits}` : digits;
}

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
  const baseUrl = input.baseUrl?.trim() || null;
  if (baseUrl) await resolvePublicWebhookDestination(baseUrl, { allowHttp: true });
  const data = {
    provider: input.provider ?? "GENERIC",
    senderId: input.senderId?.trim() || null,
    baseUrl,
    enabled: input.enabled ?? false,
    // Only overwrite secrets when a non-empty value is supplied.
    ...(input.apiKey ? { apiKey: input.apiKey } : {}),
    ...(input.apiSecret ? { apiSecret: input.apiSecret } : {}),
  };
  const row = await prisma.smsConfig.upsert({
    where: { tenantId },
    create: { tenantId, ...data },
    update: data,
  });
  return toPublicConfig(row);
}

/** Dispatch to the configured generic HTTP gateway. Throws on missing URL / non-2xx. */
async function dispatchToGateway(
  config: SmsConfigRow,
  to: string,
  body: string,
): Promise<{ id: string | null }> {
  if (!config.baseUrl) {
    throw new Error("No SMS gateway URL configured.");
  }
  const res = await requestPublicUrl(config.baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify({ to, message: body, sender: config.senderId, apiKey: config.apiKey }),
    signal: AbortSignal.timeout(8_000),
    maxResponseBytes: 64 * 1024,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Gateway responded ${res.status}`);
  }
  const result = parseFlowResponseJson(res.body);
  if (!result || typeof result !== "object") return { id: null };
  const candidate = result as { id?: unknown; messageId?: unknown };
  const id = candidate.id ?? candidate.messageId;
  return { id: typeof id === "string" ? id : null };
}

export interface SendSmsInput {
  tenantId: string;
  to: string;
  body: string;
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

  let status = "SENT";
  let providerMessageId: string | null = null;
  let error: string | null = null;
  try {
    const result = await dispatchToGateway(config, to, input.body);
    providerMessageId = result.id;
  } catch (e) {
    status = "FAILED";
    error = e instanceof Error ? e.message : String(e);
  }

  return prisma.smsMessage.create({
    data: {
      tenantId: input.tenantId,
      to,
      body: input.body,
      segments,
      status,
      provider: config.provider,
      providerMessageId,
      error,
    },
  });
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

  const segmentsCount = smsSegments(body);
  let sent = 0;
  let failed = 0;
  for (const c of contacts) {
    const to = normalizeSmsRecipient(c.phoneNumber);
    if (!to) {
      failed += 1;
      continue;
    }
    let status = "SENT";
    let providerMessageId: string | null = null;
    let error: string | null = null;
    try {
      const result = await dispatchToGateway(config, to, body);
      providerMessageId = result.id;
      sent += 1;
    } catch (e) {
      status = "FAILED";
      error = e instanceof Error ? e.message : String(e);
      failed += 1;
    }
    await prisma.smsMessage.create({
      data: {
        tenantId,
        to,
        body,
        segments: segmentsCount,
        status,
        provider: config.provider,
        providerMessageId,
        error,
      },
    });
  }
  return { total: contacts.length, sent, failed };
}
