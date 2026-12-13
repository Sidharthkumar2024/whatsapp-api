import { createHash } from "node:crypto";

export type SocialInboxChannel = "INSTAGRAM" | "FACEBOOK" | "TELEGRAM";
export function channelProviderMessageId(tenantId: string, channel: SocialInboxChannel, accountId: string, providerId: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(accountId) || !providerId.trim() || providerId.length > 1024) throw new Error("Invalid social message identity.");
  const digest = createHash("sha256").update(JSON.stringify([tenantId, channel, accountId, providerId])).digest("hex");
  return `omni:${channel}:${accountId}:${digest}`;
}
export function channelReceivingAccount(messageId: string | null | undefined, channel: SocialInboxChannel): string | null {
  const match = /^omni:(INSTAGRAM|FACEBOOK|TELEGRAM):([A-Za-z0-9_-]{1,128}):[a-f0-9]{64}$/.exec(messageId ?? "");
  return match?.[1] === channel ? match[2] : null;
}
