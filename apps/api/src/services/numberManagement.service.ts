/**
 * Per-number management: an overview with a live health check and the
 * history of quality / messaging-limit changes, the number's WhatsApp
 * business profile (read and update at Meta), and a chat link with QR.
 *
 * Every lookup is scoped by tenantId. Meta calls use the number's own token
 * (or the primary's) and never run for a disabled number.
 */
import { createPublicKey } from "node:crypto";
import QRCode from "qrcode";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { checkNumberHealth, resolveNumberCredentials, type WabaNumberHealth } from "./wabaNumber.service";
import { assertTemplateMediaUpload, uploadMetaSample } from "./templateMedia.service";
import { getMetaAppCredentials, isConfiguredMetaId } from "./platformSettings.service";
import { buildWaMeUrl } from "./qrCode.service";

export const PROFILE_VERTICALS = [
  "OTHER", "AUTO", "BEAUTY", "APPAREL", "EDU", "ENTERTAIN", "EVENT_PLAN", "FINANCE", "GROCERY", "GOVT", "HOTEL",
  "HEALTH", "NONPROFIT", "PROF_SERVICES", "RETAIL", "TRAVEL", "RESTAURANT",
] as const;

export interface NumberProfile {
  about: string; description: string; address: string; email: string; websites: string[]; vertical: string; profilePictureUrl?: string;
}

/** Pure: which health values changed since the stored ones. */
export function healthChanges(stored: { qualityRating: string | null; messagingLimitTier: string | null }, live: Pick<WabaNumberHealth, "status" | "qualityRating" | "messagingLimit">) {
  if (live.status !== "available") return [];
  const out: Array<{ kind: "quality" | "limit"; previous: string | null; current: string | null }> = [];
  if (live.qualityRating && live.qualityRating !== stored.qualityRating) out.push({ kind: "quality", previous: stored.qualityRating, current: live.qualityRating });
  if (live.messagingLimit && live.messagingLimit !== stored.messagingLimitTier) out.push({ kind: "limit", previous: stored.messagingLimitTier, current: live.messagingLimit });
  return out;
}

/** Worst first, so numbers that need attention sort to the top. */
export function qualityRank(q: string | null | undefined): number {
  const v = (q ?? "").toUpperCase();
  return v === "RED" ? 0 : v === "YELLOW" ? 1 : v === "GREEN" ? 3 : 2;
}

async function ownNumber(tenantId: string, id: string) {
  const n = await prisma.wabaNumber.findFirst({ where: { id, tenantId } });
  if (!n) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found.");
  return n;
}

function isDatasetGraphId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 32 && /^[1-9]/.test(value) && !/\D/.test(value);
}

async function datasetAccount(tenantId: string, id: string) {
  const number = await ownNumber(tenantId, id);
  if (number.status !== "ACTIVE" || !isDatasetGraphId(number.wabaId) || !isDatasetGraphId(number.phoneNumberId)) return null;
  const credentials = await resolveNumberCredentials(tenantId, number.id);
  if (credentials?.status !== "ACTIVE" || !credentials.accessToken || credentials.phoneNumberId !== number.phoneNumberId) return null;
  return { number, wabaId: number.wabaId, headers: { Authorization: `Bearer ${credentials.accessToken}` } };
}

function datasetGraphId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const fields = value as { id?: unknown; dataset_id?: unknown };
  const id = fields.id ?? fields.dataset_id;
  return isDatasetGraphId(id) ? id : null;
}

async function readDataset(account: NonNullable<Awaited<ReturnType<typeof datasetAccount>>>, checkBeforeCreate = false) {
  const response = await fetch(`${META_GRAPH_BASE}/${account.wabaId}/dataset?fields=id`, {
    headers: account.headers,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const result = await response?.json().catch(() => null);
  if (response?.ok && !result?.error) {
    const id = datasetGraphId(result);
    if (id) return [id];
    if (Array.isArray(result?.data) && (!checkBeforeCreate || result.id === undefined && result.dataset_id === undefined)) {
      const rows = (result.data as unknown[]).map(datasetGraphId);
      if (!checkBeforeCreate || rows.every((row) => row !== null) && !(rows.length === 0 && result.paging?.next)) {
        return [...new Set(rows.filter((row): row is string => row !== null))];
      }
    }
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not return the dataset. Check the connected account permissions.");
}

export async function checkNumberConversionsDataset(tenantId: string, id: string) {
  const account = await datasetAccount(tenantId, id);
  if (!account) return { status: "unavailable", datasetIds: [] };
  return { status: "available", datasetIds: await readDataset(account) };
}

export async function createNumberConversionsDataset(tenantId: string, id: string, datasetName: string) {
  const account = await datasetAccount(tenantId, id);
  if (!account) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect this number to a Meta WhatsApp Business Account first.");

  return prisma.$transaction(async (tx) => {
    // Two phone numbers can share one WABA. Serialize creation across both.
    const lockKey = `whatsapp-dataset:${account.wabaId}`;
    const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtextextended(${lockKey}, 0)) AS acquired`;
    if (!lock?.acquired) throw new ApiError(ErrorCodes.CONFLICT, 409, "A dataset request is already in progress for this account. Check the dataset again shortly.");
    const current = await tx.wabaNumber.findFirst({
      where: { id, tenantId, status: "ACTIVE", wabaId: account.wabaId, phoneNumberId: account.number.phoneNumberId, updatedAt: account.number.updatedAt },
      select: { id: true },
    });
    if (!current) throw new ApiError(ErrorCodes.CONFLICT, 409, "This WhatsApp connection changed. Reload the page and try again.");

    const existing = await readDataset(account, true);
    if (existing.length) return { status: "available", datasetIds: existing, created: false, wabaId: account.wabaId };

    const response = await fetch(`${META_GRAPH_BASE}/${account.wabaId}/dataset`, {
      method: "POST",
      headers: { ...account.headers, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ dataset_name: datasetName }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const result = await response?.json().catch(() => null);
    const datasetId = datasetGraphId(result);
    if (!response?.ok || result?.error || !datasetId) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not confirm dataset creation. Check the dataset before trying again.");
    }
    return { status: "available", datasetIds: [datasetId], created: true, wabaId: account.wabaId };
  }, { timeout: 25_000 });
}

async function getBusinessVerification(tenantId: string, number: Awaited<ReturnType<typeof ownNumber>>) {
  if (number.status !== "ACTIVE" || !number.wabaId || !/^\d+$/.test(number.wabaId)) return null;
  try {
    const creds = await resolveNumberCredentials(tenantId, number.id);
    if (creds?.status !== "ACTIVE" || !creds.accessToken || creds.phoneNumberId !== number.phoneNumberId) return null;
    const response = await fetch(`${META_GRAPH_BASE}/${number.wabaId}?fields=id,business_verification_status`, {
      headers: { Authorization: `Bearer ${creds.accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const result = await response.json();
    const status = result?.business_verification_status;
    return result?.id === number.wabaId && typeof status === "string" && /^[a-z_]{1,64}$/i.test(status) ? status.toUpperCase() : null;
  } catch {
    return null;
  }
}

export async function getNumberOverview(tenantId: string, id: string) {
  const number = await ownNumber(tenantId, id);
  const [health, businessVerification] = await Promise.all([checkNumberHealth(tenantId, id), getBusinessVerification(tenantId, number)]);
  const changes = healthChanges(number, health);
  if (changes.length) {
    await prisma.$transaction([
      prisma.wabaNumberHealthEvent.createMany({ data: changes.map((c) => ({ tenantId, wabaNumberId: id, ...c })) }),
      prisma.wabaNumber.updateMany({
        where: { id, tenantId },
        data: {
          qualityRating: changes.find((c) => c.kind === "quality")?.current ?? undefined,
          messagingLimitTier: changes.find((c) => c.kind === "limit")?.current ?? undefined,
        },
      }),
    ]);
  }
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [events, openChats, sends, latestInbound] = await Promise.all([
    prisma.wabaNumberHealthEvent.findMany({ where: { tenantId, wabaNumberId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.conversation.count({ where: { tenantId, isActive: true, OR: [{ wabaNumberId: id }, ...(number.isPrimary ? [{ wabaNumberId: null, channel: "WHATSAPP" as const }] : [])] } }),
    prisma.providerHealthSample.groupBy({
      by: ["success"], where: { tenantId, phoneNumberId: number.phoneNumberId, createdAt: { gte: since } }, _count: { _all: true },
    }),
    prisma.conversation.findFirst({
      where: { tenantId, wabaNumberId: id, channel: "WHATSAPP", lastInboundAt: { not: null } },
      orderBy: { lastInboundAt: "desc" },
      select: { lastInboundAt: true },
    }),
  ]);
  const sent = sends.find((s) => s.success)?._count._all ?? 0;
  const failed = sends.find((s) => !s.success)?._count._all ?? 0;
  return {
    number: {
      id: number.id, label: number.label, displayPhoneNumber: number.displayPhoneNumber, phoneNumberId: number.phoneNumberId,
      wabaId: number.wabaId, isPrimary: number.isPrimary, status: number.status, createdAt: number.createdAt,
    },
    health,
    businessVerification,
    events,
    lastIncomingMessageAt: latestInbound?.lastInboundAt ?? null,
    last30Days: { sent, failed, openChats },
  };
}

async function meta(tenantId: string, id: string) {
  const creds = await resolveNumberCredentials(tenantId, id);
  if (!creds) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Number not found.");
  if (creds.status === "DISABLED") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This number is disconnected.");
  if (!creds.accessToken) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect this number to WhatsApp first.");
  return creds as { phoneNumberId: string; accessToken: string };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function getNumberProfile(tenantId: string, id: string): Promise<NumberProfile> {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const fields = encodeURIComponent("about,description,address,email,websites,vertical,profile_picture_url");
  const res = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile?fields=${fields}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: Array<Record<string, unknown>>; error?: { message?: string; code?: number } };
  if (body.error?.code === 190) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta rejected this number's access token. It may have expired or been revoked. Update the connection credentials, then reload the profile.");
  }
  if (!res.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, body.error?.message ?? "WhatsApp did not return the profile.");
  const p = body.data?.[0] ?? {};
  return {
    about: text(p.about, 139), description: text(p.description, 512), address: text(p.address, 256), email: text(p.email, 128),
    websites: Array.isArray(p.websites) ? p.websites.filter((w): w is string => typeof w === "string").slice(0, 2) : [],
    vertical: text(p.vertical, 40) || "OTHER",
    profilePictureUrl: typeof p.profile_picture_url === "string" && p.profile_picture_url.startsWith("https://") ? p.profile_picture_url : undefined,
  };
}

export async function updateNumberProfile(tenantId: string, id: string, input: Partial<NumberProfile>): Promise<NumberProfile> {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const res = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...input }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, body.error?.message ?? "WhatsApp did not save the profile.");
  return getNumberProfile(tenantId, id);
}

export async function updateNumberPhoto(tenantId: string, id: string, bytes: Buffer, mimeType: string): Promise<NumberProfile> {
  assertTemplateMediaUpload("image", mimeType, bytes);
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const { appId } = await getMetaAppCredentials();
  if (!isConfiguredMetaId(appId)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Configure the Meta App ID before uploading a profile photo.");
  const signal = AbortSignal.timeout(30_000);
  const handle = await uploadMetaSample(appId, accessToken, { bytes, mimeType }, signal);
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", profile_picture_handle: handle }),
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not save the profile photo.");
  return getNumberProfile(tenantId, id);
}

export async function updateNumberPin(tenantId: string, id: string, pin: string): Promise<void> {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ pin }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not confirm the PIN change. Check this number in WhatsApp Manager.");
  }
}

export async function requestNumberDisplayName(tenantId: string, id: string, name: string): Promise<void> {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ new_display_name: name }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not confirm the display name request.");
  }
}

export async function deregisterNumberAtMeta(tenantId: string, id: string, confirmedPhoneNumberId: string): Promise<void> {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  if (phoneNumberId !== confirmedPhoneNumberId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The phone number ID does not match.");
  }
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/deregister`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const result = await response?.json().catch(() => null);
  if (!response?.ok || result?.success !== true) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not confirm deregistration. Check the number status before retrying.");
  }
}

export async function numberCallingSettings(tenantId: string, id: string, enabled?: boolean) {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const url = `${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/settings`;
  const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };
  if (enabled !== undefined) {
    const response = await fetch(url, {
      method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ calling: { status: enabled ? "ENABLED" : "DISABLED" } }),
    });
    if (!response.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta could not update calling settings.");
  }
  const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
  const body = await response.json().catch(() => null);
  const status = (body?.calling ?? body?.data?.[0]?.calling)?.status;
  if (!response.ok || typeof status !== "string" || !["enabled", "disabled"].includes(status.toLowerCase())) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Calling status is unavailable for this number.");
  }
  return { enabled: status.toLowerCase() === "enabled" };
}

export async function uploadNumberFlowsPublicKey(tenantId: string, id: string, pem: string): Promise<void> {
  if (!pem.startsWith("-----BEGIN PUBLIC KEY-----") || !pem.endsWith("-----END PUBLIC KEY-----")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter an RSA public key in PEM format.");
  }
  try {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails?.modulusLength !== 2048) throw new Error();
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a valid 2048-bit RSA public key.");
  }
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const body = new FormData();
  body.set("business_public_key", pem);
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_encryption`, {
    method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body,
    redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta did not confirm the Flows public key upload.");
  }
}

/** Chat link and QR for this number, with an optional prefilled message. */
export async function getNumberLink(tenantId: string, id: string, message?: string) {
  const number = await ownNumber(tenantId, id);
  const phone = (number.displayPhoneNumber ?? "").replace(/[^0-9]/g, "");
  if (phone.length < 7) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This number has no phone number saved yet.");
  const url = buildWaMeUrl(phone, message || null);
  return { url, svg: await QRCode.toString(url, { type: "svg", margin: 1, width: 240 }) };
}
