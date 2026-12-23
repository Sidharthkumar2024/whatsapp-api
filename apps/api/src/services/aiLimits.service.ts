// =====================================================================
// AI limits (ADR-077).
//
// Monthly spending limit: once this calendar month's (UTC) AI cost reaches
// the tenant's limit, every AI call is refused before the provider is
// called, and business admins get one alert per month.
//
// Per-chat reply limit: the inbox AI auto-reply stops after N AI replies in
// one chat within 24 hours. The chat is handed to the team: the bot pauses
// on that chat and admins / team leads are alerted.
//
// Everything is tenant-scoped. Costs use AiUsage.costInCents.
// =====================================================================
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, UserRole } from "@nexaflow/shared";
import { notifyTenantRoles } from "./notification.service";

export const AI_LIMIT_MAX_CAP_CENTS = 100_000_000; // $1,000,000
export const AI_LIMIT_MAX_CHAT_REPLIES = 500;
const DAY_MS = 86_400_000;

export function monthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Pure: has the month's spend reached the limit? (null limit = never) */
export function spendCapReached(monthToDateCents: number, capCents: number | null | undefined): boolean {
  return capCents != null && capCents >= 0 && monthToDateCents >= capCents;
}

async function aiCentsSince(tenantId: string, since: Date): Promise<number> {
  const sum = await prisma.aiUsage.aggregate({
    where: { tenantId, createdAt: { gte: since } },
    _sum: { costInCents: true },
  });
  return sum._sum.costInCents ?? 0;
}

export const monthToDateAiCents = (tenantId: string, now = new Date()) => aiCentsSince(tenantId, monthStart(now));

export function dayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export interface AiLimits {
  monthlyCapCents: number | null;
  dailyCapCents: number | null;
  chatReplyCap: number | null;
  monthToDateCents: number;
  todayCents: number;
  monthStart: string;
}

export async function getAiLimits(tenantId: string): Promise<AiLimits> {
  const [tenant, spent, today] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { aiMonthlyCapCents: true, aiDailyCapCents: true, aiChatReplyCap: true } }),
    monthToDateAiCents(tenantId),
    aiCentsSince(tenantId, dayStart()),
  ]);
  return {
    monthlyCapCents: tenant?.aiMonthlyCapCents ?? null,
    chatReplyCap: tenant?.aiChatReplyCap ?? null,
    dailyCapCents: tenant?.aiDailyCapCents ?? null,
    monthToDateCents: spent,
    todayCents: today,
    monthStart: monthStart().toISOString(),
  };
}

export async function setAiLimits(tenantId: string, input: { monthlyCapCents: number | null; dailyCapCents?: number | null; chatReplyCap: number | null }) {
  const before = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { aiMonthlyCapCents: true, aiDailyCapCents: true, aiChatReplyCap: true } });
  await prisma.tenant.update({
    where: { id: tenantId },
    // A new or raised limit can alert again this month if it is reached.
    data: {
      aiMonthlyCapCents: input.monthlyCapCents, aiChatReplyCap: input.chatReplyCap, aiCapAlertedMonth: null,
      ...(input.dailyCapCents !== undefined ? { aiDailyCapCents: input.dailyCapCents, aiDailyCapAlertedOn: null } : {}),
    },
  });
  return { before, after: await getAiLimits(tenantId) };
}

export const AI_DAILY_LIMIT_MESSAGE = "Today's AI spending limit is reached. A business admin can raise it under AI usage.";
export const AI_SPEND_LIMIT_MESSAGE = "This month's AI spending limit is reached. A business admin can raise it under AI usage.";

/**
 * Refuse AI work once the monthly limit is reached. Sends the monthly alert
 * the first time (claimed with a conditional update so it goes out once).
 */
export async function assertAiSpendAllowed(tenantId: string, now = new Date()): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { aiMonthlyCapCents: true, aiCapAlertedMonth: true, aiDailyCapCents: true, aiDailyCapAlertedOn: true },
  });
  if (tenant?.aiDailyCapCents != null && spendCapReached(await aiCentsSince(tenantId, dayStart(now)), tenant.aiDailyCapCents)) {
    const today = now.toISOString().slice(0, 10);
    if (tenant.aiDailyCapAlertedOn !== today) {
      const claimed = await prisma.tenant.updateMany({
        where: { id: tenantId, OR: [{ aiDailyCapAlertedOn: null }, { aiDailyCapAlertedOn: { not: today } }] },
        data: { aiDailyCapAlertedOn: today },
      });
      if (claimed.count === 1) {
        void notifyTenantRoles({
          tenantId, roles: [UserRole.BUSINESS_ADMIN], type: "AI_LIMIT", title: "Daily AI spending limit reached",
          body: "AI features are paused until tomorrow or until the limit is raised. Chats with the AI bot go to your team.",
          linkUrl: "/ai-usage",
        }).catch((error) => console.warn("[ai-limits] alert failed", error));
      }
    }
    throw new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, AI_DAILY_LIMIT_MESSAGE);
  }
  if (tenant?.aiMonthlyCapCents == null) return;
  const spent = await monthToDateAiCents(tenantId, now);
  if (!spendCapReached(spent, tenant.aiMonthlyCapCents)) return;
  const month = monthKey(now);
  if (tenant.aiCapAlertedMonth !== month) {
    const claimed = await prisma.tenant.updateMany({
      where: { id: tenantId, OR: [{ aiCapAlertedMonth: null }, { aiCapAlertedMonth: { not: month } }] },
      data: { aiCapAlertedMonth: month },
    });
    if (claimed.count === 1) {
      void notifyTenantRoles({
        tenantId,
        roles: [UserRole.BUSINESS_ADMIN],
        type: "AI_LIMIT",
        title: "Monthly AI spending limit reached",
        body: "AI features are paused until next month or until the limit is raised. Chats with the AI bot go to your team.",
        linkUrl: "/ai-usage",
      }).catch((error) => console.warn("[ai-limits] alert failed", error));
    }
  }
  throw new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, AI_SPEND_LIMIT_MESSAGE);
}

/** AI replies sent in one chat in the last 24 hours. */
export async function aiRepliesInChat(tenantId: string, conversationId: string, now = new Date(), excludeMessageId?: string): Promise<number> {
  return prisma.message.count({
    where: {
      conversationId,
      conversation: { tenantId },
      direction: MessageDirection.OUTBOUND,
      aiGenerated: true,
      ...(excludeMessageId ? { id: { not: excludeMessageId } } : {}),
      createdAt: { gte: new Date(now.getTime() - DAY_MS) },
    },
  });
}

export function chatCapReached(sent: number, cap: number | null | undefined): boolean {
  return cap != null && cap >= 0 && sent >= cap;
}

/**
 * Hand a chat from the AI bot to the team: pause the bot on this chat (until
 * someone resumes it) and alert admins and team leads. Only acts once: a chat
 * whose bot is already paused is left alone.
 */
export async function handChatToTeam(tenantId: string, conversationId: string, reason: "chat_limit" | "monthly_limit" | "agent_escalated" | "agent_failed", channel = "WHATSAPP"): Promise<boolean> {
  const paused = await prisma.conversation.updateMany({
    where: { id: conversationId, tenantId, ...(channel === "WHATSAPP" ? { chatbotPaused: false } : {
      OR: [{ chatbotPaused: false }, { chatbotPaused: true, chatbotPausedUntil: { lte: new Date() } }],
    }) },
    data: { chatbotPaused: true, chatbotPausedUntil: null },
  });
  if (paused.count !== 1) return false;
  void notifyTenantRoles({
    tenantId,
    roles: [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD],
    type: "AI_HANDOFF",
    title: reason === "chat_limit" ? "AI reply limit reached in a chat" : reason === "monthly_limit" ? "AI paused: monthly limit reached" : "AI chat needs your team",
    body: reason === "chat_limit"
      ? "The AI bot stopped replying in this chat and handed it to your team."
      : reason === "monthly_limit" ? "The AI bot can't reply until the monthly AI limit is raised. This chat needs your team." : "The AI bot paused this chat and handed it to your team.",
    linkUrl: `/inbox?conversation=${encodeURIComponent(conversationId)}${channel === "WHATSAPP" ? "" : `&channel=${encodeURIComponent(channel)}`}`,
  }).catch((error) => console.warn("[ai-limits] handoff alert failed", error));
  return true;
}
