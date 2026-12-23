import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export const SUPPORTED_INBOX_CHANNELS = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"] as const;
export type InboxChannel = typeof SUPPORTED_INBOX_CHANNELS[number];
export type ChannelAvailability = Record<InboxChannel, boolean>;
export const CHANNEL_FEATURE_KEYS = {
  WHATSAPP: "channelWhatsApp", INSTAGRAM: "channelInstagram", FACEBOOK: "channelMessenger", WEBCHAT: "channelWebchat", TELEGRAM: "channelTelegram",
} as const;

const all = (enabled: boolean): ChannelAvailability => ({ WHATSAPP: enabled, INSTAGRAM: enabled, FACEBOOK: enabled, WEBCHAT: enabled, TELEGRAM: false });

/** Null means legacy defaults. Malformed saved configuration never grants access. */
export function parseChannelAvailability(raw: string | null | undefined): ChannelAvailability {
  if (raw == null) return all(true);
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return all(false);
    const row = value as Record<string, unknown>;
    if (Object.keys(row).some(key => !SUPPORTED_INBOX_CHANNELS.includes(key as InboxChannel)) ||
        Object.values(row).some(value => typeof value !== "boolean")) return all(false);
    return Object.fromEntries([...SUPPORTED_INBOX_CHANNELS.map(channel => [channel, channel === "TELEGRAM" ? row[channel] === true : row[channel] !== false])]) as ChannelAvailability;
  } catch { return all(false); }
}

export function intersectChannelFeatures(channels: ChannelAvailability, flags: Record<string, boolean>): ChannelAvailability {
  return Object.fromEntries([...SUPPORTED_INBOX_CHANNELS.map(channel => [channel, channels[channel] && (channel === "TELEGRAM" ? flags[CHANNEL_FEATURE_KEYS[channel]] === true : flags[CHANNEL_FEATURE_KEYS[channel]] !== false)])]) as ChannelAvailability;
}

export async function getGlobalChannelAvailability(db: Pick<Prisma.TransactionClient, "platformSetting"> = prisma) {
  const row = await db.platformSetting.findUnique({ where: { id: "platform" }, select: { channelAvailability: true, updatedAt: true } });
  return { channels: parseChannelAvailability(row?.channelAvailability), updatedAt: row?.updatedAt.toISOString() ?? null };
}

/** Apply AFTER marketplace grants: neither a product nor a user override can reopen a global switch. */
export async function applyGlobalChannelFeatures(flags: Record<string, boolean>): Promise<void> {
  let channels: ChannelAvailability;
  try { channels = (await getGlobalChannelAvailability()).channels; }
  catch { channels = all(false); }
  for (const channel of SUPPORTED_INBOX_CHANNELS) flags[CHANNEL_FEATURE_KEYS[channel]] = channels[channel] && (channel === "TELEGRAM" ? flags[CHANNEL_FEATURE_KEYS[channel]] === true : flags[CHANNEL_FEATURE_KEYS[channel]] !== false);
}

export async function getEffectiveChannelAvailability(tenantId?: string | null) {
  const global = await getGlobalChannelAvailability();
  if (!tenantId) return global;
  // Lazy import avoids the features -> availability -> features initialization cycle.
  const { getTenantFeatures } = await import("./features.service");
  const flags = await getTenantFeatures(tenantId);
  return { channels: intersectChannelFeatures(global.channels, flags), updatedAt: global.updatedAt };
}

/** Internal Inbox history only. Never use this helper to authorize effects. */
export async function getConversationHistoryChannelAvailability(tenantId: string) {
  const global = await getGlobalChannelAvailability();
  const active = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!active) return { channels: all(false), updatedAt: global.updatedAt };
  const { getTenantConversationHistoryFeatures } = await import("./features.service");
  return { channels: intersectChannelFeatures(global.channels, await getTenantConversationHistoryFeatures(tenantId)), updatedAt: global.updatedAt };
}

export async function assertConversationHistoryChannelAvailable(channel: string, tenantId: string) {
  if (!SUPPORTED_INBOX_CHANNELS.includes(channel as InboxChannel) || !(await getConversationHistoryChannelAvailability(tenantId)).channels[channel as InboxChannel]) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This conversation's channel is unavailable.");
}

export async function assertChannelAvailable(channel: string, tenantId?: string | null): Promise<void> {
  if (!SUPPORTED_INBOX_CHANNELS.includes(channel as InboxChannel)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This messaging channel is unavailable.");
  const availability = await getEffectiveChannelAvailability(tenantId);
  if (!availability.channels[channel as InboxChannel]) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This messaging channel is disabled by the platform or workspace administrator.");
}

export async function isChannelAvailable(channel: string, tenantId?: string | null): Promise<boolean> {
  try { await assertChannelAvailable(channel, tenantId); return true; } catch { return false; }
}
