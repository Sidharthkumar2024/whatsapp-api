import { Prisma, prismaRead as prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const DAY_MS = 86_400_000;
const HOME_DAYS = 14;

type DailyRow = { day: string; sent: bigint; delivered: bigint; read: bigint; received: bigint };
type ConversationRow = {
  open: bigint; unassigned: bigint; started: bigint; closed: bigint; medianFirstResponseSeconds: number | null;
};

export async function getHomeAnalytics(tenantId: string, options: {
  wabaNumberId?: string;
  canReadCampaigns: boolean;
  now?: Date;
}) {
  const { wabaNumberId, canReadCampaigns, now = new Date() } = options;
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const since = new Date(today.getTime() - (HOME_DAYS - 1) * DAY_MS);
  // Prisma's Date parameters are timestamptz, while these columns store UTC
  // wall times without a zone. Convert the bound values, not the columns.
  const utcSince = Prisma.sql`(${since}::timestamptz AT TIME ZONE 'UTC')`;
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
  const scope = Prisma.sql`c."tenantId" = ${tenantId} AND c."channel" = 'WHATSAPP' ${numberScope}`;
  // Campaign records from the older sender may have reused a different inbox
  // conversation. The campaign establishes channel but cannot prove a number.
  const messageScope = number
    ? Prisma.sql`${scope} AND m."campaignId" IS NULL`
    : Prisma.sql`c."tenantId" = ${tenantId} AND (c."channel" = 'WHATSAPP' OR (m."campaignId" IS NOT NULL AND m."direction" = 'OUTBOUND'))`;
  const openScope = Prisma.sql`c."isActive" AND (c."snoozedUntil" IS NULL OR c."snoozedUntil" <= ${utcNow})`;
  // Group in PostgreSQL so even a busy workspace transfers at most 14
  // aggregate rows and never loads customer message bodies for Home.
  const [dayRows, conversationRows, recentCampaigns] = await Promise.all([
    prisma.$queryRaw<DailyRow[]>`
      SELECT to_char(m."createdAt", 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" IN ('SENT','DELIVERED','READ')) AS sent,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" IN ('DELIVERED','READ')) AS delivered,
        COUNT(*) FILTER (WHERE m."direction" = 'OUTBOUND' AND m."status" = 'READ') AS read,
        COUNT(*) FILTER (WHERE m."direction" = 'INBOUND') AS received
      FROM "Message" m JOIN "Conversation" c ON c."id" = m."conversationId"
      WHERE ${messageScope} AND m."createdAt" >= ${utcSince} AND m."createdAt" < ${utcNow}
      GROUP BY 1
    `,
    prisma.$queryRaw<ConversationRow[]>`
      SELECT COUNT(*) FILTER (WHERE ${openScope}) AS open,
        COUNT(*) FILTER (WHERE ${openScope} AND c."agentId" IS NULL) AS unassigned,
        COUNT(*) FILTER (WHERE c."createdAt" >= ${utcSince} AND c."createdAt" < ${utcNow}) AS started,
        COUNT(*) FILTER (WHERE NOT c."isActive" AND c."updatedAt" >= ${utcSince} AND c."updatedAt" < ${utcNow}) AS closed,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY c."firstResponseSeconds")
          FILTER (WHERE c."createdAt" >= ${utcSince} AND c."createdAt" < ${utcNow} AND c."firstResponseSeconds" >= 0) AS "medianFirstResponseSeconds"
      FROM "Conversation" c WHERE ${scope}
    `,
    canReadCampaigns ? prisma.campaign.findMany({
      where: { tenantId },
      select: { id: true, name: true, status: true, createdAt: true, sentCount: true, deliveredCount: true, readCount: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
    }) : Promise.resolve(null),
  ]);

  const dayByDate = new Map(dayRows.map((row) => [row.day, row]));
  const days = Array.from({ length: HOME_DAYS }, (_, index) => {
    const day = new Date(since.getTime() + index * DAY_MS).toISOString().slice(0, 10);
    const row = dayByDate.get(day);
    return {
      day, sent: Number(row?.sent ?? 0), delivered: Number(row?.delivered ?? 0),
      read: Number(row?.read ?? 0), received: Number(row?.received ?? 0),
    };
  });
  const totals = days.reduce((total, day) => ({
    sent: total.sent + day.sent, delivered: total.delivered + day.delivered,
    read: total.read + day.read, received: total.received + day.received,
  }), { sent: 0, delivered: 0, read: 0, received: 0 });
  const conversation = conversationRows[0];
  return {
    scope: number ? { numberId: number.id, label: number.label, phone: number.displayPhoneNumber } : null,
    period: { from: since.toISOString(), through: now.toISOString(), timeZone: "UTC" as const },
    days,
    totals,
    conversations: {
      open: Number(conversation?.open ?? 0),
      unassigned: Number(conversation?.unassigned ?? 0),
      started: Number(conversation?.started ?? 0),
      closed: Number(conversation?.closed ?? 0),
      medianFirstResponseSeconds: conversation?.medianFirstResponseSeconds ?? null,
    },
    recentCampaigns,
  };
}
