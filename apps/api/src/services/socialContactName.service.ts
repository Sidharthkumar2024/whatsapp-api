import { prisma, SocialPlatform, SocialAccountStatus } from "@nexaflow/db";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { emitToConversation } from "../lib/realtime";

/**
 * ADR-166: Meta's message webhook carries only an ID, so a new Messenger or
 * Instagram contact starts with a plain label. This asks Meta for the name
 * once the message is saved. A name someone typed is never replaced.
 */
export const SOCIAL_CONTACT_LABEL = { FACEBOOK: "Messenger contact", INSTAGRAM: "Instagram contact" } as const;

export interface SocialContactNameInput {
  tenantId: string;
  channel: keyof typeof SOCIAL_CONTACT_LABEL;
  accountId: string;
  /** The sender's ID for this account. */
  externalId: string;
  contactId: string;
  conversationId: string;
}

async function accountToken({ tenantId, channel, accountId }: SocialContactNameInput) {
  const account = channel === "FACEBOOK"
    ? await prisma.socialAccount.findFirst({ where: { tenantId, platform: SocialPlatform.FACEBOOK, externalId: accountId, status: SocialAccountStatus.CONNECTED }, select: { accessToken: true } })
    : await prisma.instagramAccount.findFirst({ where: { tenantId, igUserId: accountId, connected: true }, select: { accessToken: true } });
  return account?.accessToken ? decryptTokenIfNeeded(account.accessToken) : null;
}

/** Best effort: any failure leaves the label, and the next message tries again. */
export async function fillSocialContactName(input: SocialContactNameInput): Promise<boolean> {
  try {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.externalId)) return false;
    const contact = await prisma.contact.findFirst({ where: { id: input.contactId, tenantId: input.tenantId }, select: { name: true, phoneNumber: true } });
    const unnamed = contact && (contact.name === SOCIAL_CONTACT_LABEL[input.channel] || contact.name === contact.phoneNumber);
    if (!unnamed) return false;
    const token = await accountToken(input);
    if (!token) return false;
    const fields = input.channel === "FACEBOOK" ? "name" : "name,username";
    const response = await fetch(`${META_GRAPH_BASE}/${input.externalId}?fields=${fields}`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const profile = await response.json() as { name?: unknown; username?: unknown };
    const name = [profile.name, profile.username].map(value => typeof value === "string" ? value.trim().slice(0, 120) : "").find(Boolean);
    if (!name) return false;
    const { count } = await prisma.contact.updateMany({ where: { id: input.contactId, tenantId: input.tenantId, name: contact.name }, data: { name } });
    if (count) emitToConversation(input.tenantId, input.conversationId, "conversation:updated", { conversationId: input.conversationId });
    return count > 0;
  } catch { return false; }
}
