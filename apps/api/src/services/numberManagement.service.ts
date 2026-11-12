/**
 * Per-number management: an overview with a live health check and the
 * history of quality / messaging-limit changes, the number's WhatsApp
 * business profile (read and update at Meta), and a chat link with QR.
 *
 * Every lookup is scoped by tenantId. Meta calls use the number's own token
 * (or the primary's) and never run for a disabled number.
 */
import QRCode from "qrcode";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { checkNumberHealth, resolveNumberCredentials, type WabaNumberHealth } from "./wabaNumber.service";
import { buildWaMeUrl } from "./qrCode.service";

export const PROFILE_VERTICALS = [
  "OTHER", "AUTO", "BEAUTY", "APPAREL", "EDU", "ENTERTAIN", "EVENT_PLAN", "FINANCE", "GROCERY", "GOVT", "HOTEL",
  "HEALTH", "NONPROFIT", "PROF_SERVICES", "RETAIL", "TRAVEL", "RESTAURANT",
] as const;

export interface NumberProfile {
  about: string; description: string; address: string; email: string; websites: string[]; vertical: string;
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

export async function getNumberOverview(tenantId: string, id: string) {
  const number = await ownNumber(tenantId, id);
  const health = await checkNumberHealth(tenantId, id);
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
  const [events, openChats, sends] = await Promise.all([
    prisma.wabaNumberHealthEvent.findMany({ where: { tenantId, wabaNumberId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.conversation.count({ where: { tenantId, isActive: true, OR: [{ wabaNumberId: id }, ...(number.isPrimary ? [{ wabaNumberId: null, channel: "WHATSAPP" as const }] : [])] } }),
    prisma.providerHealthSample.groupBy({
      by: ["success"], where: { tenantId, phoneNumberId: number.phoneNumberId, createdAt: { gte: since } }, _count: { _all: true },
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
    events,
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
  const fields = encodeURIComponent("about,description,address,email,websites,vertical");
  const res = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile?fields=${fields}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = (await res.json().catch(() => ({}))) as { data?: Array<Record<string, unknown>>; error?: { message?: string } };
  if (!res.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, body.error?.message ?? "WhatsApp did not return the profile.");
  const p = body.data?.[0] ?? {};
  return {
    about: text(p.about, 139), description: text(p.description, 512), address: text(p.address, 256), email: text(p.email, 128),
    websites: Array.isArray(p.websites) ? p.websites.filter((w): w is string => typeof w === "string").slice(0, 2) : [],
    vertical: text(p.vertical, 40) || "OTHER",
  };
}

export async function updateNumberProfile(tenantId: string, id: string, input: Partial<NumberProfile>): Promise<NumberProfile> {
  const { phoneNumberId, accessToken } = await meta(tenantId, id);
  const res = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/whatsapp_business_profile`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...input }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, body.error?.message ?? "WhatsApp did not save the profile.");
  return getNumberProfile(tenantId, id);
}

/** Chat link and QR for this number, with an optional prefilled message. */
export async function getNumberLink(tenantId: string, id: string, message?: string) {
  const number = await ownNumber(tenantId, id);
  const phone = (number.displayPhoneNumber ?? "").replace(/[^0-9]/g, "");
  if (phone.length < 7) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This number has no phone number saved yet.");
  const url = buildWaMeUrl(phone, message || null);
  return { url, svg: await QRCode.toString(url, { type: "svg", margin: 1, width: 240 }) };
}
