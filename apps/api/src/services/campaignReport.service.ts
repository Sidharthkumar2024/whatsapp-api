import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus } from "@nexaflow/shared";
import { csvEscape } from "./analyticsExport.service";

const REPORT_DAYS = 30;
const MS_PER_DAY = 86_400_000;
const CAMPAIGN_SUMMARY_PAGE_SIZE = 25;

interface CampaignDay {
  day: string;
  sent: bigint;
  delivered: bigint;
  read: bigint;
}

export async function getCampaignDeliverySummary(tenantId: string, after?: string, now = new Date()) {
  const cursor = after ? await prisma.campaign.findFirst({
    where: { tenantId, id: after },
    select: { id: true, createdAt: true },
  }) : null;
  if (after && !cursor) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign page not found.");

  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const since = new Date(today.getTime() - (REPORT_DAYS - 1) * MS_PER_DAY);
  // Bound parameters are timestamptz. Stored timestamps use UTC wall time.
  const [aggregate, campaigns, activity] = await Promise.all([
    prisma.campaign.aggregate({
      where: { tenantId },
      _sum: { sentCount: true, deliveredCount: true, readCount: true, failedCount: true },
    }),
    prisma.campaign.findMany({
      where: { tenantId, ...(cursor && {
        OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }],
      }) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: CAMPAIGN_SUMMARY_PAGE_SIZE + 1,
      select: {
        id: true, name: true, status: true, createdAt: true, totalContacts: true,
        sentCount: true, deliveredCount: true, readCount: true, failedCount: true,
      },
    }),
    prisma.$queryRaw<CampaignDay[]>`
      SELECT to_char(m."createdAt", 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE m."status" IN ('SENT', 'DELIVERED', 'READ')) AS sent,
        COUNT(*) FILTER (WHERE m."status" IN ('DELIVERED', 'READ')) AS delivered,
        COUNT(*) FILTER (WHERE m."status" = 'READ') AS read
      FROM "Message" m
      JOIN "Campaign" campaign ON campaign."id" = m."campaignId" AND campaign."tenantId" = ${tenantId}
      JOIN "Conversation" c ON c."id" = m."conversationId" AND c."tenantId" = ${tenantId}
      JOIN "Contact" contact ON contact."id" = c."contactId" AND contact."tenantId" = ${tenantId}
      WHERE m."direction" = 'OUTBOUND'
        AND m."createdAt" >= (${since}::timestamptz AT TIME ZONE 'UTC')
        AND m."createdAt" < (${now}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY 1
    `,
  ]);

  const byDay = new Map(activity.map((row) => [row.day, row]));
  const days = Array.from({ length: REPORT_DAYS }, (_, index) => {
    const day = new Date(since.getTime() + index * MS_PER_DAY).toISOString().slice(0, 10);
    const row = byDay.get(day);
    return { day, sent: Number(row?.sent ?? 0), delivered: Number(row?.delivered ?? 0), read: Number(row?.read ?? 0) };
  });
  return {
    totals: {
      sent: aggregate._sum.sentCount ?? 0,
      delivered: aggregate._sum.deliveredCount ?? 0,
      read: aggregate._sum.readCount ?? 0,
      failed: aggregate._sum.failedCount ?? 0,
    },
    period: { from: since.toISOString(), through: now.toISOString(), timeZone: "UTC" as const },
    days,
    campaigns: campaigns.slice(0, CAMPAIGN_SUMMARY_PAGE_SIZE),
    next: campaigns.length > CAMPAIGN_SUMMARY_PAGE_SIZE ? campaigns[CAMPAIGN_SUMMARY_PAGE_SIZE - 1].id : null,
  };
}

interface ReportFilters {
  status?: MessageStatus;
  search?: string;
}

export async function findCampaignReport(tenantId: string, campaignId: string) {
  const campaign = await prisma.campaign.findFirst({
    where: { tenantId, id: campaignId },
    select: {
      id: true,
      name: true,
      status: true,
      totalContacts: true,
      sentCount: true,
      deliveredCount: true,
      readCount: true,
      failedCount: true,
      template: { select: { name: true } },
    },
  });
  if (!campaign) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
  // People who wrote back within 3 days of their campaign message.
  const rows = await Promise.resolve().then(() => prisma.$queryRaw<Array<{ replied: number }>>(Prisma.sql`
    SELECT COUNT(DISTINCT o."conversationId")::int AS replied
    FROM "Message" o
    JOIN "Conversation" c ON c."id" = o."conversationId"
    WHERE o."campaignId" = ${campaign.id} AND c."tenantId" = ${tenantId} AND o."direction" = 'OUTBOUND'
      AND EXISTS (
        SELECT 1 FROM "Message" i
        WHERE i."conversationId" = o."conversationId" AND i."direction" = 'INBOUND'
          AND i."createdAt" > o."createdAt" AND i."createdAt" <= o."createdAt" + interval '3 days'
      )`)).catch(() => [{ replied: 0 }]);
  const skipped = await Promise.resolve().then(() => prisma.campaignSkip.count({ where: { tenantId, campaignId: campaign.id } })).catch(() => 0);
  return { ...campaign, repliedWithin3Days: rows[0]?.replied ?? 0, skippedCount: skipped };
}

/** Recipients left out of this run, and why (ADR-086). */
export async function listCampaignSkips(tenantId: string, campaignId: string, after?: string) {
  const pageSize = 50;
  const rows = await prisma.campaignSkip.findMany({
    where: { tenantId, campaignId, ...(after ? { id: { lt: after } } : {}) },
    orderBy: { id: "desc" },
    take: pageSize + 1,
    select: { id: true, phone: true, name: true, reason: true, createdAt: true },
  });
  return { rows: rows.slice(0, pageSize), next: rows.length > pageSize ? rows[pageSize - 1].id : null };
}

function reportWhere(tenantId: string, campaignId: string, filters: ReportFilters): Prisma.MessageWhereInput {
  const search = filters.search;
  return {
    campaignId,
    campaign: { tenantId },
    direction: MessageDirection.OUTBOUND,
    status: filters.status,
    conversation: {
      tenantId,
      contact: {
        tenantId,
        OR: search ? [
          { name: { contains: search, mode: "insensitive" } },
          { phoneNumber: { contains: search } },
        ] : undefined,
      },
    },
  };
}

async function readAttempts(where: Prisma.MessageWhereInput, take: number, after?: string) {
  return prisma.message.findMany({
    where: { ...where, id: after ? { lt: after } : undefined },
    orderBy: { id: "desc" },
    take,
    select: {
      id: true,
      status: true,
      createdAt: true,
      deliveredAt: true,
      readAt: true,
      failureReason: true,
      conversation: { select: { contact: { select: { name: true, phoneNumber: true } } } },
    },
  });
}

export async function listCampaignReportAttempts(
  tenantId: string,
  campaignId: string,
  filters: ReportFilters & { after?: string },
) {
  const pageSize = 25;
  const rows = await readAttempts(reportWhere(tenantId, campaignId, filters), pageSize + 1, filters.after);
  const next = rows.length > pageSize ? rows[pageSize - 1].id : null;
  return { rows: rows.slice(0, pageSize), next };
}

function spreadsheetCell(value: string | null): string {
  // Keep phone numbers as text and prevent spreadsheet formula execution.
  return csvEscape(value && /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? `'${value}` : value);
}

export async function* campaignReportCsv(tenantId: string, campaignId: string, filters: ReportFilters) {
  const batchSize = 1000;
  const where = { ...reportWhere(tenantId, campaignId, filters), createdAt: { lte: new Date() } };
  yield "Contact,Phone,Status,Attempted at (UTC),Delivered at (UTC),Read at (UTC),Failure reason\r\n";
  let after: string | undefined;
  for (;;) {
    const rows = await readAttempts(where, batchSize, after);
    if (!rows.length) return;
    yield rows.map((row) => [
      row.conversation.contact.name,
      row.conversation.contact.phoneNumber,
      row.status,
      row.createdAt.toISOString(),
      row.deliveredAt?.toISOString() ?? null,
      row.readAt?.toISOString() ?? null,
      row.failureReason,
    ].map(spreadsheetCell).join(",")).join("\r\n") + "\r\n";
    if (rows.length < batchSize) return;
    after = rows[rows.length - 1].id;
  }
}
