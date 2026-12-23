import { encryptToken } from "../lib/tokenCrypto";
import { assertNativeConnectionCapacity } from "./planConnectionLimits.service";
import { lockPlanConnectionTenant } from "./planEntitlements.service";
import { prisma, ConversationChannel } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { assertChannelAvailable, getEffectiveChannelAvailability, isChannelAvailable } from "./channelAvailability.service";
import { signedSocialInboundAt } from "./nativeAiReplyOutbox.service";
import { validateEnhancedCommentOptions, type EnhancedCommentOptions } from "./commentAutomationOptions";
import { validateCommentContinuationTarget } from "./commentContinuation.service";

// =====================================================================
// Instagram automation — connect an IG account and run keyword auto-replies
// (DM bot, comment replies, comment→DM). matchAutoReply is pure + unit-tested;
// the IG webhook/dispatch wiring activates once an account is connected.
// =====================================================================

export const IG_TRIGGERS = ["DM", "COMMENT"] as const;
export const IG_REPLY_VIA = ["DM", "COMMENT"] as const;
export const IG_MATCH_TYPES = ["CONTAINS", "EXACT", "ANY", "AI_INTENT"] as const;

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
  await assertChannelAvailable("INSTAGRAM", tenantId);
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
  if (input.connected !== false) await assertChannelAvailable("INSTAGRAM", tenantId);
  const connected = input.connected ?? true;
  const data = {
    username: input.username?.trim() || null,
    igUserId: input.igUserId?.trim() || null,
    pageId: input.pageId?.trim() || null,
    connected,
    connectedAt: connected ? new Date() : null,
    ...(input.accessToken ? { accessToken: encryptToken(input.accessToken) } : {}),
  };
  const row = await prisma.$transaction(async tx => {
    if (connected) await lockPlanConnectionTenant(tx, tenantId);
    const current = await tx.instagramAccount.findUnique({ where: { tenantId }, select: { id: true } });
    if (connected) await assertNativeConnectionCapacity(tx, tenantId, "INSTAGRAM", { store: "INSTAGRAM", id: current?.id, accountId: data.igUserId });
    return tx.instagramAccount.upsert({
    where: { tenantId },
    create: { tenantId, ...data },
    update: data,
  });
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

export interface RuleInput extends EnhancedCommentOptions {
  name: string;
  trigger?: string;
  replyVia?: string;
  matchType?: string;
  keywords?: string[];
  responseText: string;
  enabled?: boolean;
  order?: number;
  platform?: string;
  postIds?: string[];
  publicReply?: string | null;
  publicReplyVariants?: string[];
  oncePerSender?: boolean;
  intent?: string | null;
  waNumberId?: string | null;
  waText?: string | null;
}

const RULE_PLATFORMS = ["INSTAGRAM", "FACEBOOK", "ALL"] as const;

export function validateCommentRuleOptions(rule: Pick<RuleInput, "trigger" | "replyVia" | "matchType" | "intent" | "waNumberId" | "waText" | "publicReply" | "publicReplyVariants" | "oncePerSender" | "platform" | "continuationType" | "continuationTargetId" | "autoHide" | "autoLike">) {
  validateEnhancedCommentOptions(rule);
  if (rule.oncePerSender && rule.trigger !== "COMMENT") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Once per sender is available only for comment rules.");
  }
  if (rule.matchType === "AI_INTENT" && (rule.trigger !== "COMMENT" || !rule.intent?.trim())) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "AI intent needs a comment rule and a description of the intent.");
  }
  if ((rule.waNumberId || rule.waText?.trim()) && (rule.trigger !== "COMMENT" || rule.replyVia !== "DM")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Continue on WhatsApp requires a private reply to a comment.");
  }
  if (rule.waText?.trim() && !rule.waNumberId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a WhatsApp number for the opening message.");
  }
  if (rule.publicReplyVariants?.length) {
    if (rule.trigger !== "COMMENT") {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Public reply rotation requires a comment rule.");
    }
    if (rule.replyVia === "DM" && !rule.publicReply?.trim()) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the first public note before adding variants.");
    }
  }
}

async function validateRuleTarget(tenantId: string, input: RuleInput) {
  validateCommentRuleOptions(input);
  await validateCommentContinuationTarget(tenantId, input);
  if (!input.waNumberId || input.enabled === false) return;
  const number = await prisma.wabaNumber.findFirst({
    where: { id: input.waNumberId, tenantId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!number) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an active WhatsApp number from this workspace.");
}

function oneOf(value: unknown, allowed: readonly string[], fallback: string): string {
  const v = String(value ?? "").toUpperCase();
  return allowed.includes(v) ? v : fallback;
}

export async function listRules(tenantId: string) {
  const { channels } = await getEffectiveChannelAvailability(tenantId);
  const platforms = [channels.INSTAGRAM ? "INSTAGRAM" : null, channels.FACEBOOK ? "FACEBOOK" : null, channels.INSTAGRAM || channels.FACEBOOK ? "ALL" : null].filter((value): value is string => value !== null);
  return prisma.instagramAutoReply.findMany({ where: { tenantId, platform: { in: platforms } }, orderBy: { order: "asc" } });
}

async function assertRuleChannel(tenantId: string, platform: string | undefined, waNumberId?: string | null) {
  if (platform === "ALL") { await assertChannelAvailable("INSTAGRAM", tenantId); await assertChannelAvailable("FACEBOOK", tenantId); }
  else await assertChannelAvailable(platform === "FACEBOOK" ? "FACEBOOK" : "INSTAGRAM", tenantId);
  if (waNumberId) await assertChannelAvailable("WHATSAPP", tenantId);
}

export async function createRule(tenantId: string, input: RuleInput) {
  await assertRuleChannel(tenantId, input.platform, input.waNumberId);
  const trigger = oneOf(input.trigger, IG_TRIGGERS, "DM");
  const replyVia = oneOf(input.replyVia, IG_REPLY_VIA, "DM");
  const matchType = oneOf(input.matchType, IG_MATCH_TYPES, "CONTAINS");
  await validateRuleTarget(tenantId, { ...input, trigger, replyVia, matchType });
  return prisma.instagramAutoReply.create({
    data: {
      tenantId,
      name: input.name.trim(),
      trigger,
      replyVia,
      matchType,
      keywords: (input.keywords ?? []).map((k) => k.trim()).filter(Boolean).slice(0, 50),
      responseText: input.responseText.trim(),
      enabled: input.enabled ?? true,
      order: input.order ?? 0,
      platform: oneOf(input.platform, RULE_PLATFORMS, "INSTAGRAM"),
      postIds: [...new Set((input.postIds ?? []).map((p) => p.trim()).filter(Boolean))].slice(0, 20),
      publicReply: input.publicReply?.trim() || null,
      publicReplyVariants: input.publicReplyVariants ?? [],
      oncePerSender: input.oncePerSender ?? false,
      intent: input.intent?.trim() || null,
      waNumberId: input.waNumberId || null,
      waText: input.waText?.trim() || null,
      continuationType: input.continuationType ?? "NONE",
      continuationTargetId: input.continuationType && input.continuationType !== "NONE" ? input.continuationTargetId ?? null : null,
      autoHide: input.autoHide ?? false,
      autoLike: input.autoLike ?? false,
    },
  });
}

export async function updateRule(tenantId: string, id: string, input: Partial<RuleInput>) {
  const existing = await prisma.instagramAutoReply.findFirst({ where: { id, tenantId } });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Rule not found.");
  }
  const waNumberId = input.waNumberId !== undefined ? input.waNumberId : existing.waNumberId;
  if (input.enabled !== false) await assertRuleChannel(tenantId, input.platform ?? existing.platform, waNumberId);
  const nextRule = { ...existing, ...input };
  const oncePerSender = input.oncePerSender ?? (nextRule.trigger === "COMMENT" ? existing.oncePerSender : false);
  const clearsRotation = nextRule.trigger !== "COMMENT" || (nextRule.replyVia === "DM" && !nextRule.publicReply?.trim());
  // Older editors omit variants. Clearing their public reply must still turn
  // off the public note, even if the rule was previously using rotation.
  const publicReplyVariants = input.publicReplyVariants ?? (clearsRotation ? [] : existing.publicReplyVariants);
  await validateRuleTarget(tenantId, { ...nextRule, publicReplyVariants, oncePerSender });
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
  if (input.oncePerSender !== undefined || nextRule.trigger !== "COMMENT" && existing.oncePerSender) data.oncePerSender = oncePerSender;
  if (input.platform !== undefined) data.platform = oneOf(input.platform, RULE_PLATFORMS, "INSTAGRAM");
  if (input.postIds !== undefined) data.postIds = [...new Set(input.postIds.map((p) => p.trim()).filter(Boolean))].slice(0, 20);
  if (input.publicReply !== undefined) data.publicReply = input.publicReply?.trim() || null;
  if (input.publicReplyVariants !== undefined || (clearsRotation && existing.publicReplyVariants?.length)) {
    data.publicReplyVariants = publicReplyVariants;
  }
  if (input.intent !== undefined) data.intent = input.intent?.trim() || null;
  if (input.waNumberId !== undefined) data.waNumberId = input.waNumberId || null;
  if (input.waText !== undefined) data.waText = input.waText?.trim() || null;
  if (input.continuationType !== undefined) data.continuationType = input.continuationType;
  if (input.continuationTargetId !== undefined || input.continuationType === "NONE") data.continuationTargetId = input.continuationType === "NONE" ? null : input.continuationTargetId ?? null;
  if (input.autoHide !== undefined) data.autoHide = input.autoHide;
  if (input.autoLike !== undefined) data.autoLike = input.autoLike;
  return prisma.instagramAutoReply.update({ where: { id, tenantId }, data });
}

export async function deleteRule(tenantId: string, id: string): Promise<void> {
  const existing = await prisma.instagramAutoReply.findFirst({ where: { id, tenantId } });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Rule not found.");
  }
  await prisma.instagramAutoReply.delete({ where: { id, tenantId } });
}

/** Preview which rule would fire for a given message/comment (test box). */
export async function previewMatch(tenantId: string, text: string, trigger: string) {
  const rules = await listRules(tenantId);
  const matched = matchAutoReply(rules as unknown as AutoReplyRule[], text, trigger);
  return { matched };
}

// ---- Inbound webhook (DM bot + comment automation) ----

export interface IgEvent {
  igUserId: string; // the connected IG account that received the event
  trigger: "DM" | "COMMENT";
  text: string;
  senderId: string;
  commentId?: string;
  providerMessageId?: string;
  unsupportedMedia?: boolean;
  inboundAt?: Date;
  inboundReplyId?: string;
  replyToProviderMessageId?: string;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
function asStr(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * Pure: extract DM + comment events from a Meta IG webhook payload. DMs arrive
 * under entry[].messaging[]; comments under entry[].changes[] (field "comments").
 */
export function parseInstagramWebhook(body: unknown): IgEvent[] {
  const out: IgEvent[] = [];
  const entries = asObj(body).entry;
  if (!Array.isArray(entries)) return out;
  for (const raw of entries) {
    const entry = asObj(raw);
    const entryId = asStr(entry.id);

    const messaging = entry.messaging;
    if (Array.isArray(messaging)) {
      for (const mRaw of messaging) {
        const m = asObj(mRaw);
        const message = asObj(m.message);
        const senderId = asStr(asObj(m.sender).id);
        const recipientId = asStr(asObj(m.recipient).id);
        const receiver = recipientId || entryId;
        const providerMessageId = asStr(message.mid);
        if (message.is_echo === true || message.is_self === true || message.is_deleted === true ||
            !providerMessageId.trim() || providerMessageId.length > 1024 || !/^[A-Za-z0-9_-]{1,128}$/.test(senderId) || !/^[A-Za-z0-9_-]{1,128}$/.test(receiver) || senderId === receiver || senderId === entryId ||
            (entryId && recipientId && entryId !== recipientId)) continue;
        const unsupportedMedia = message.is_unsupported === true || (Array.isArray(message.attachments) && message.attachments.length > 0);
        const text = asStr(message.text) || (unsupportedMedia ? "[Attachment received. Open it in Instagram to view.]" : "");
        const inboundAt = signedSocialInboundAt(m.timestamp);
        const inboundReplyId = asStr(asObj(message.quick_reply).payload).slice(0, 256);
        const replyToProviderMessageId = asStr(asObj(message.reply_to).mid).slice(0, 1024);
        if (text) out.push({ igUserId: receiver, trigger: "DM", text, senderId, providerMessageId, ...(unsupportedMedia ? { unsupportedMedia: true } : {}), ...(inboundAt ? { inboundAt } : {}),
          ...(inboundReplyId ? { inboundReplyId } : {}), ...(replyToProviderMessageId ? { replyToProviderMessageId } : {}) });
      }
    }

    const changes = entry.changes;
    if (Array.isArray(changes)) {
      for (const cRaw of changes) {
        const ch = asObj(cRaw);
        if (ch.field !== "comments") continue;
        const v = asObj(ch.value);
        const text = asStr(v.text);
        const senderId = asStr(asObj(v.from).id);
        if (text && senderId) {
          const commentId = asStr(v.id);
          out.push({
            igUserId: entryId,
            trigger: "COMMENT",
            text,
            senderId,
            ...(commentId ? { commentId } : {}),
          });
        }
      }
    }
  }
  return out;
}

export interface IgOutcome extends IgEvent {
  status: "no_account" | "no_match" | "matched" | "duplicate" | "invalid_message";
  ruleId?: string;
  replyVia?: string;
  reply?: string;
}

/**
 * Resolve each event to its tenant + matching auto-reply rule. The actual Graph
 * API send activates once the account has an access token (guarded); for now the
 * matched reply + target are returned so the webhook can dispatch/log.
 */
export async function processInstagramEvents(events: IgEvent[]): Promise<IgOutcome[]> {
  const outcomes: IgOutcome[] = [];
  for (const ev of events) {
    if (ev.trigger === "DM" && (!ev.providerMessageId || !ev.igUserId || !ev.senderId || ev.senderId === ev.igUserId)) {
      outcomes.push({ ...ev, status: "invalid_message" }); continue;
    }
    const accounts = await prisma.instagramAccount.findMany({ where: { igUserId: ev.igUserId, connected: true }, take: 2 });
    if (accounts.length > 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "The Instagram account binding is ambiguous.");
    const account = accounts.length === 1 ? accounts[0] : null;
    if (!account) { outcomes.push({ ...ev, status: "no_account" }); continue; }
    if (ev.trigger === "DM") {
      const { ingestInboundChannelMessage } = await import("./channelIngest.service");
      const result = await ingestInboundChannelMessage({ tenantId: account.tenantId, channel: ConversationChannel.INSTAGRAM,
        externalId: ev.senderId, receivingAccountId: ev.igUserId, providerMessageId: ev.providerMessageId, text: ev.text,
        ...(ev.inboundReplyId ? { inboundReplyId: ev.inboundReplyId } : {}), ...(ev.replyToProviderMessageId ? { replyToProviderMessageId: ev.replyToProviderMessageId } : {}),
        ...(ev.inboundAt && !ev.unsupportedMedia ? { inboundAt: ev.inboundAt, nativeReplyEligible: true } : {}) });
      if (result.duplicate) { outcomes.push({ ...ev, status: "duplicate" }); continue; }
      if (ev.unsupportedMedia) { outcomes.push({ ...ev, status: "no_match" }); continue; }
    }
    if (!await isChannelAvailable("INSTAGRAM", account.tenantId)) { outcomes.push({ ...ev, status: "no_match" }); continue; }
    const rules = await prisma.instagramAutoReply.findMany({ where: { tenantId: account.tenantId } });
    const matched = matchAutoReply(rules as unknown as AutoReplyRule[], ev.text, ev.trigger);
    if (!matched) {
      outcomes.push({ ...ev, status: "no_match" });
      continue;
    }
    outcomes.push({
      ...ev,
      status: "matched",
      ruleId: matched.id,
      replyVia: matched.replyVia,
      reply: matched.responseText,
    });
  }
  return outcomes;
}
