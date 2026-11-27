import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export const SUPPORTED_INBOX_CHANNELS = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"] as const;
export type InboxChannel = typeof SUPPORTED_INBOX_CHANNELS[number];
export type ChannelAvailability = Record<InboxChannel, boolean> & { TELEGRAM: false };
export const CHANNEL_FEATURE_KEYS = {
  WHATSAPP: "channelWhatsApp", INSTAGRAM: "channelInstagram", FACEBOOK: "channelMessenger", WEBCHAT: "channelWebchat",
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
    return Object.fromEntries([...SUPPORTED_INBOX_CHANNELS.map(channel => [channel, row[channel] !== false]), ["TELEGRAM", false]]) as ChannelAvailability;
  } catch { return all(false); }
}

export function intersectChannelFeatures(channels: ChannelAvailability, flags: Record<string, boolean>): ChannelAvailability {
  return Object.fromEntries([...SUPPORTED_INBOX_CHANNELS.map(channel => [channel, channels[channel] && flags[CHANNEL_FEATURE_KEYS[channel]] !== false]), ["TELEGRAM", false]]) as ChannelAvailability;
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
  for (const channel of SUPPORTED_INBOX_CHANNELS) flags[CHANNEL_FEATURE_KEYS[channel]] = channels[channel] && flags[CHANNEL_FEATURE_KEYS[channel]] !== false;
}

export async function getEffectiveChannelAvailability(tenantId?: string | null) {
  const global = await getGlobalChannelAvailability();
  if (!tenantId) return global;
  // Lazy import avoids the features -> availability -> features initialization cycle.
  const { getTenantFeatures } = await import("./features.service");
  const flags = await getTenantFeatures(tenantId);
  return { channels: intersectChannelFeatures(global.channels, flags), updatedAt: global.updatedAt };
}

export async function assertChannelAvailable(channel: string, tenantId?: string | null): Promise<void> {
  if (!SUPPORTED_INBOX_CHANNELS.includes(channel as InboxChannel)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This messaging channel is unavailable.");
  const availability = await getEffectiveChannelAvailability(tenantId);
  if (!availability.channels[channel as InboxChannel]) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This messaging channel is disabled by the platform or workspace administrator.");
}

export async function isChannelAvailable(channel: string, tenantId?: string | null): Promise<boolean> {
  try { await assertChannelAvailable(channel, tenantId); return true; } catch { return false; }
}
