import { Prisma, prismaRead as prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { ChatAccess } from "./conversationAccess";

const DAY_MS = 86_400_000;
const HOME_DAYS = 14;

type DailyRow = { day: string; sent: bigint; delivered: bigint; read: bigint; received: bigint; failed: bigint };
type ConversationRow = {
  open: bigint; unassigned: bigint; started: bigint; closed: bigint; medianFirstResponseSeconds: number | null;
  firstResponseSamples: bigint;
};
type HumanReplyRow = { medianFirstHumanReplySeconds: number | null; firstHumanReplySamples: bigint };

export async function getHomeAnalytics(tenantId: string, options: {
  wabaNumberId?: string;
  canReadCampaigns: boolean;
  userId?: string;
  access?: ChatAccess | null;
  now?: Date;
  range?: { from: Date; to: Date };
  includeRecentCampaigns?: boolean;
}) {
  const { wabaNumberId, canReadCampaigns, userId, access, now = new Date(), range, includeRecentCampaigns = true } = options;
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const since = range?.from ?? new Date(today.getTime() - (HOME_DAYS - 1) * DAY_MS);
  const lastDay = range?.to ?? today;
  const through = new Date(Math.min(now.getTime(), lastDay.getTime() + DAY_MS));
  const dayCount = (lastDay.getTime() - since.getTime()) / DAY_MS + 1;
  // Prisma's Date parameters are timestamptz, while these columns store UTC
  // wall times without a zone. Convert the bound values, not the columns.
  const utcSince = Prisma.sql`(${since}::timestamptz AT TIME ZONE 'UTC')`;
  const utcThrough = Prisma.sql`(${through}::timestamptz AT TIME ZONE 'UTC')`;
  const utcNow = Prisma.sql`(${now}::timestamptz AT TIME ZONE 'UTC')`;
  const number = wabaNumberId ? await prisma.wabaNumber.findFirst({
    where: { id: wabaNumberId, tenantId },
    select: { id: true, isPrimary: true, label: true, displayPhoneNumber: true },
  }) : null;
  if (wabaNumberId && !number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");

  // Legacy conversations have no number binding and belong to the primary.
  const numberScope = !number ? Prisma.empty : number.isPrimary
    ? Prisma.sql`AND (c."wabaNumberId" = ${number.id} OR c."wabaNumberId" IS NULL)`
    : Prisma.sql`AND c."wabaNumberId" = ${number.id}`;
  let assignmentScope = Prisma.empty;
  if (access?.chatScope === "assigned" || (access?.chatScope === "team" && !access.teamId)) {
    assignmentScope = Prisma.sql`AND c."agentId" = ${userId ?? ""}`;
  } else if (access?.chatScope === "team") {
    assignmentScope = Prisma.sql`AND (c."agentId" = ${userId ?? ""} OR c."teamId" = ${access.teamId})`;
  }
  const allowedNumbers = access?.numberIds ?? [];
  const roleNumberScope = allowedNumbers.length ? Prisma.sql`AND (
    c."wabaNumberId" IN (${Prisma.join(allowedNumbers)})
    OR (c."wabaNumberId" IS NULL AND EXISTS (
      SELECT 1 FROM "WabaNumber" n WHERE n."tenantId" = ${tenantId} AND n."isPrimary" AND n."id" IN (${Prisma.join(allowedNumbers)})
    ))
  )` : Prisma.empty;
  const scope = Prisma.sql`c."tenantId" = ${tenantId} AND c."channel" = 'WHATSAPP' ${numberScope} ${assignmentScope} ${roleNumberScope}`;
  // Campaign records from the older sender may have reused a different inbox
  // conversation. The campaign establishes channel but cannot prove a number.
  const messageScope = number
    ? Prisma.sql`${scope} AND m."campaignId" IS NULL`
    : canReadCampaigns && assignmentScope === Prisma.empty && roleNumberScope === Prisma.empty
      ? Prisma.sql`c."tenantId" = ${tenantId} AND (c."channel" = 'WHATSAPP' OR (m."campaignId" IS NOT NULL AND m."direction" = 'OUTBOUND'))`
      : Prisma.sql`${scope} AND m."campaignId" IS NULL`;
  const openScope = Prisma.sql`c."isActive" AND (c."snoozedUntil" IS NULL OR c."snoozedUntil" <= ${utcNow})`;
  const manualReply = Prisma.sql`m."direction" = 'OUTBOUND' AND m."inboxHumanReply" IS TRUE
    AND m."status" IN ('SENT','DELIVERED','READ') AND NOT m."hiddenInInbox" AND m."campaignId" IS NULL`;
  // Transfer one aggregate row per day and no message bodies.
  const [dayRows, conversationRows, humanReplies, recentCampaigns] = await Promise.all([
    prisma.$queryRaw<DailyRow[]>`
      SELECT to_char(m."createdAt", 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" IN ('SENT','DELIVERED','READ')) AS sent,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" IN ('DELIVERED','READ')) AS delivered,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" = 'READ') AS read,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" = 'FAILED') AS failed,
        COUNT(*) FILTER (WHERE m."direction" = 'INBOUND') AS received
      FROM "Message" m JOIN "Conversation" c ON c."id" = m."conversationId"
      WHERE ${messageScope} AND m."createdAt" >= ${utcSince} AND m."createdAt" < ${utcThrough}
      GROUP BY 1
    `,
    prisma.$queryRaw<ConversationRow[]>`
      SELECT COUNT(*) FILTER (WHERE ${openScope}) AS open,
        COUNT(*) FILTER (WHERE ${openScope} AND c."agentId" IS NULL) AS unassigned,
        COUNT(*) FILTER (WHERE c."createdAt" >= ${utcSince} AND c."createdAt" < ${utcThrough}) AS started,
        COUNT(*) FILTER (WHERE NOT c."isActive" AND c."updatedAt" >= ${utcSince} AND c."updatedAt" < ${utcThrough}) AS closed,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY c."firstResponseSeconds")
          FILTER (WHERE c."createdAt" >= ${utcSince} AND c."createdAt" < ${utcThrough} AND c."firstResponseSeconds" >= 0) AS "medianFirstResponseSeconds",
        COUNT(*) FILTER (WHERE c."createdAt" >= ${utcSince} AND c."createdAt" < ${utcThrough} AND c."firstResponseSeconds" >= 0) AS "firstResponseSamples"
      FROM "Conversation" c WHERE ${scope}
    `,
    prisma.$queryRaw<HumanReplyRow[]>`
      WITH tracked AS (
        SELECT DISTINCT c."id"
        FROM "Message" m JOIN "Conversation" c ON c."id" = m."conversationId"
        WHERE ${scope} AND ${manualReply} AND m."createdAt" > ${utcSince} AND m."createdAt" < ${utcThrough}
      )
      SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (reply.at - inbound.at)))
          AS "medianFirstHumanReplySeconds",
        COUNT(*) AS "firstHumanReplySamples"
      FROM tracked c
      JOIN LATERAL (
        SELECT m."createdAt" AS at, m."inboxHumanReply" AS tracked
        FROM "Message" m
        WHERE m."conversationId" = c."id" AND m."direction" = 'INBOUND' AND NOT m."hiddenInInbox"
        ORDER BY m."createdAt", m."id" LIMIT 1
      ) inbound ON inbound.tracked IS FALSE AND inbound.at >= ${utcSince} AND inbound.at < ${utcThrough}
      JOIN LATERAL (
        SELECT m."createdAt" AS at
        FROM "Message" m
        WHERE m."conversationId" = c."id" AND ${manualReply}
          AND m."createdAt" > inbound.at AND m."createdAt" < ${utcThrough}
        ORDER BY m."createdAt", m."id" LIMIT 1
      ) reply ON TRUE
    `,
    canReadCampaigns && includeRecentCampaigns ? prisma.campaign.findMany({
      where: { tenantId },
      select: { id: true, name: true, status: true, createdAt: true, totalContacts: true, sentCount: true, deliveredCount: true, readCount: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
    }) : Promise.resolve(null),
  ]);

  const dayByDate = new Map(dayRows.map((row) => [row.day, row]));
  const days = Array.from({ length: dayCount }, (_, index) => {
    const day = new Date(since.getTime() + index * DAY_MS).toISOString().slice(0, 10);
    const row = dayByDate.get(day);
    return {
      day, sent: Number(row?.sent ?? 0), delivered: Number(row?.delivered ?? 0),
      read: Number(row?.read ?? 0), received: Number(row?.received ?? 0), failed: Number(row?.failed ?? 0),
    };
  });
  const totals = days.reduce((total, day) => ({
    sent: total.sent + day.sent, delivered: total.delivered + day.delivered,
    read: total.read + day.read, received: total.received + day.received, failed: total.failed + day.failed,
  }), { sent: 0, delivered: 0, read: 0, received: 0, failed: 0 });
  const conversation = conversationRows[0];
  return {
    scope: number ? { numberId: number.id, label: number.label, phone: number.displayPhoneNumber } : null,
    period: { from: since.toISOString(), through: through.toISOString(), timeZone: "UTC" as const },
    days,
    totals,
    conversations: {
      open: Number(conversation?.open ?? 0),
      unassigned: Number(conversation?.unassigned ?? 0),
      started: Number(conversation?.started ?? 0),
      closed: Number(conversation?.closed ?? 0),
      medianFirstResponseSeconds: conversation?.medianFirstResponseSeconds ?? null,
      firstResponseSamples: Number(conversation?.firstResponseSamples ?? 0),
      medianFirstHumanReplySeconds: humanReplies[0]?.medianFirstHumanReplySeconds ?? null,
      firstHumanReplySamples: Number(humanReplies[0]?.firstHumanReplySamples ?? 0),
    },
    recentCampaigns,
  };
}
