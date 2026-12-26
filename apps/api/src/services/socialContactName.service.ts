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

const RETRY_AFTER_MS = 10 * 60_000;
const lastTried = new Map<string, number>();

interface ListedConversation { id: string; channel: string; contact: { id: string; name: string; phoneNumber: string } | null }

/**
 * ADR-167: chats saved before ADR-166, or whose first lookup failed, get their
 * name when the inbox lists them. A few per request, and each contact at most
 * once in ten minutes, so an unavailable profile never floods Meta.
 */
export function fillListedSocialContactNames(tenantId: string, conversations: ListedConversation[], now = Date.now()): void {
  if (lastTried.size > 5_000) lastTried.clear();
  let started = 0;
  for (const { id, channel, contact } of conversations) {
    if (started >= 5) return;
    if (!contact || (channel !== "FACEBOOK" && channel !== "INSTAGRAM")) continue;
    if (contact.name !== contact.phoneNumber && contact.name !== SOCIAL_CONTACT_LABEL[channel]) continue;
    const [prefix, accountId, externalId, ...rest] = contact.phoneNumber.split(":");
    if (prefix.toUpperCase() !== channel || !accountId || !externalId || rest.length) continue;
    if (now - (lastTried.get(contact.id) ?? -Infinity) < RETRY_AFTER_MS) continue;
    lastTried.set(contact.id, now);
    started += 1;
    void fillSocialContactName({ tenantId, channel, accountId, externalId, contactId: contact.id, conversationId: id });
  }
}
