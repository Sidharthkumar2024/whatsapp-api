import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Instagram automation — connect an IG account and run keyword auto-replies
// (DM bot, comment replies, comment→DM). matchAutoReply is pure + unit-tested;
// the IG webhook/dispatch wiring activates once an account is connected.
// =====================================================================

export const IG_TRIGGERS = ["DM", "COMMENT"] as const;
export const IG_REPLY_VIA = ["DM", "COMMENT"] as const;
export const IG_MATCH_TYPES = ["CONTAINS", "EXACT", "ANY"] as const;

export interface AutoReplyRule {
  id?: string;
  name?: string;
  trigger: string;
  replyVia: string;
  matchType: string;
  keywords: string[];
  responseText: string;
  enabled: boolean;
  order: number;
}

/**
 * Pure: the first enabled rule for `trigger` (lowest order wins) whose keywords
 * match `text`. CONTAINS = text includes any keyword; EXACT = trimmed equality;
 * ANY = catch-all. Returns null when nothing matches.
 */
export function matchAutoReply<T extends AutoReplyRule>(
  rules: T[],
  text: string,
  trigger: string,
): T | null {
  const candidates = rules
    .filter((r) => r.enabled && r.trigger === trigger)
    .sort((a, b) => a.order - b.order);
  const hay = (text ?? "").toLowerCase();
  const hayTrimmed = hay.trim();
  for (const r of candidates) {
    if (r.matchType === "ANY") return r;
    const kws = (r.keywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (kws.length === 0) continue;
    if (r.matchType === "EXACT" && kws.includes(hayTrimmed)) return r;
    if (r.matchType === "CONTAINS" && kws.some((k) => hay.includes(k))) return r;
  }
  return null;
}

// ---- Account ----

export interface AccountPublic {
  connected: boolean;
  username: string | null;
  igUserId: string | null;
  pageId: string | null;
  hasAccessToken: boolean;
  connectedAt: string | null;
}

interface AccountRow {
  connected: boolean;
  username: string | null;
  igUserId: string | null;
  pageId: string | null;
  accessToken: string | null;
  connectedAt: Date | null;
}

export function toPublicAccount(row: AccountRow | null): AccountPublic {
  return {
    connected: row?.connected ?? false,
    username: row?.username ?? null,
    igUserId: row?.igUserId ?? null,
    pageId: row?.pageId ?? null,
    hasAccessToken: Boolean(row?.accessToken),
    connectedAt: row?.connectedAt ? row.connectedAt.toISOString() : null,
  };
}

export async function getAccount(tenantId: string): Promise<AccountPublic> {
  return toPublicAccount(await prisma.instagramAccount.findUnique({ where: { tenantId } }));
}

export interface AccountInput {
  username?: string | null;
  igUserId?: string | null;
  pageId?: string | null;
  accessToken?: string | null;
  connected?: boolean;
}

export async function upsertAccount(tenantId: string, input: AccountInput): Promise<AccountPublic> {
  const connected = input.connected ?? true;
  const data = {
    username: input.username?.trim() || null,
    igUserId: input.igUserId?.trim() || null,
    pageId: input.pageId?.trim() || null,
    connected,
    connectedAt: connected ? new Date() : null,
    ...(input.accessToken ? { accessToken: input.accessToken } : {}),
  };
  const row = await prisma.instagramAccount.upsert({
    where: { tenantId },
    create: { tenantId, ...data },
    update: data,
  });
  return toPublicAccount(row);
}

export async function disconnectAccount(tenantId: string): Promise<AccountPublic> {
  const row = await prisma.instagramAccount.upsert({
    where: { tenantId },
    create: { tenantId, connected: false },
    update: { connected: false, accessToken: null, connectedAt: null },
  });
  return toPublicAccount(row);
}

// ---- Rules ----

export interface RuleInput {
  name: string;
  trigger?: string;
  replyVia?: string;
  matchType?: string;
  keywords?: string[];
  responseText: string;
  enabled?: boolean;
  order?: number;
}

function oneOf(value: unknown, allowed: readonly string[], fallback: string): string {
  const v = String(value ?? "").toUpperCase();
  return allowed.includes(v) ? v : fallback;
}

export async function listRules(tenantId: string) {
  return prisma.instagramAutoReply.findMany({ where: { tenantId }, orderBy: { order: "asc" } });
}

export async function createRule(tenantId: string, input: RuleInput) {
  return prisma.instagramAutoReply.create({
    data: {
      tenantId,
      name: input.name.trim(),
      trigger: oneOf(input.trigger, IG_TRIGGERS, "DM"),
      replyVia: oneOf(input.replyVia, IG_REPLY_VIA, "DM"),
      matchType: oneOf(input.matchType, IG_MATCH_TYPES, "CONTAINS"),
      keywords: (input.keywords ?? []).map((k) => k.trim()).filter(Boolean).slice(0, 50),
      responseText: input.responseText.trim(),
      enabled: input.enabled ?? true,
      order: input.order ?? 0,
    },
  });
}

export async function updateRule(tenantId: string, id: string, input: Partial<RuleInput>) {
  const existing = await prisma.instagramAutoReply.findFirst({ where: { id, tenantId } });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Rule not found.");
  }
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.trigger !== undefined) data.trigger = oneOf(input.trigger, IG_TRIGGERS, "DM");
  if (input.replyVia !== undefined) data.replyVia = oneOf(input.replyVia, IG_REPLY_VIA, "DM");
  if (input.matchType !== undefined) data.matchType = oneOf(input.matchType, IG_MATCH_TYPES, "CONTAINS");
  if (input.keywords !== undefined)
    data.keywords = input.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 50);
  if (input.responseText !== undefined) data.responseText = input.responseText.trim();
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.order !== undefined) data.order = input.order;
  return prisma.instagramAutoReply.update({ where: { id }, data });
}

export async function deleteRule(tenantId: string, id: string): Promise<void> {
  const existing = await prisma.instagramAutoReply.findFirst({ where: { id, tenantId } });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Rule not found.");
  }
  await prisma.instagramAutoReply.delete({ where: { id } });
}

/** Preview which rule would fire for a given message/comment (test box). */
export async function previewMatch(tenantId: string, text: string, trigger: string) {
  const rules = await prisma.instagramAutoReply.findMany({ where: { tenantId } });
  const matched = matchAutoReply(rules as unknown as AutoReplyRule[], text, trigger);
  return { matched };
}
