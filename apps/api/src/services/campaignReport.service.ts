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
  attempt?: number;
}

function campaignAttemptScope(tenantId: string, campaignId: string) {
  return Prisma.sql`
    FROM "Message" m
    JOIN "Campaign" campaign ON campaign."id" = m."campaignId" AND campaign."tenantId" = ${tenantId}
    JOIN "Conversation" c ON c."id" = m."conversationId" AND c."tenantId" = ${tenantId}
    JOIN "Contact" contact ON contact."id" = c."contactId" AND contact."tenantId" = ${tenantId}
    WHERE m."campaignId" = ${campaignId} AND m."direction" = 'OUTBOUND'
  `;
}

// A retry or resumed run may open a different conversation for the same contact.
// Ranking is based on all recorded attempts for that recipient, in creation order.
const attemptOrdinal = Prisma.sql`ROW_NUMBER() OVER (PARTITION BY c."contactId" ORDER BY m."createdAt", m."id")`;

interface AttemptCounts {
  attempt: bigint;
  total: bigint;
  processing: bigint;
  sent: bigint;
  delivered: bigint;
  read: bigint;
  failed: bigint;
}

async function summarizeAttempts(tenantId: string, campaignId: string) {
  const [counts, failures] = await Promise.all([
    prisma.$queryRaw<AttemptCounts[]>(Prisma.sql`
      WITH ranked AS (
        SELECT m."status", ${attemptOrdinal} AS attempt
        ${campaignAttemptScope(tenantId, campaignId)}
      )
      SELECT attempt, COUNT(*) AS total,
        COUNT(*) FILTER (WHERE "status" = 'PENDING') AS processing,
        COUNT(*) FILTER (WHERE "status" IN ('SENT', 'DELIVERED', 'READ')) AS sent,
        COUNT(*) FILTER (WHERE "status" IN ('DELIVERED', 'READ')) AS delivered,
        COUNT(*) FILTER (WHERE "status" = 'READ') AS read,
        COUNT(*) FILTER (WHERE "status" = 'FAILED') AS failed
      FROM ranked
      GROUP BY attempt
      ORDER BY attempt
    `),
    prisma.message.groupBy({
      by: ["failureReason"],
      where: reportWhere(tenantId, campaignId, { status: MessageStatus.FAILED }),
      _count: { _all: true },
    }),
  ]);

  const attemptBreakdown = counts.map((row) => ({
    attempt: Number(row.attempt),
    total: Number(row.total),
    processing: Number(row.processing),
    sent: Number(row.sent),
    delivered: Number(row.delivered),
    read: Number(row.read),
    failed: Number(row.failed),
  }));
  const grouped = new Map<string | null, number>();
  for (const { failureReason, _count } of failures) {
    const reason = failureReason?.trim() || null;
    grouped.set(reason, (grouped.get(reason) ?? 0) + _count._all);
  }
  const failureReasons = Array.from(grouped, ([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || (a.reason ?? "").localeCompare(b.reason ?? ""));
  return {
    processingCount: attemptBreakdown.reduce((total, row) => total + row.processing, 0),
    attemptBreakdown,
    failureReasons,
  };
}

export async function requireCampaignReportId(tenantId: string, campaignId: string) {
  const campaign = await prisma.campaign.findFirst({ where: { tenantId, id: campaignId }, select: { id: true } });
  if (!campaign) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
  return campaign.id;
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
  const [rows, skipped, summary] = await Promise.all([
    Promise.resolve().then(() => prisma.$queryRaw<Array<{ replied: number }>>(Prisma.sql`
    SELECT COUNT(DISTINCT o."conversationId")::int AS replied
    FROM "Message" o
    JOIN "Conversation" c ON c."id" = o."conversationId"
    WHERE o."campaignId" = ${campaign.id} AND c."tenantId" = ${tenantId} AND o."direction" = 'OUTBOUND'
      AND EXISTS (
        SELECT 1 FROM "Message" i
        WHERE i."conversationId" = o."conversationId" AND i."direction" = 'INBOUND'
          AND i."createdAt" > o."createdAt" AND i."createdAt" <= o."createdAt" + interval '3 days'
      )`)).catch(() => [{ replied: 0 }]),
    Promise.resolve().then(() => prisma.campaignSkip.count({ where: { tenantId, campaignId: campaign.id } })).catch(() => 0),
    summarizeAttempts(tenantId, campaign.id),
  ]);
  return { ...campaign, repliedWithin3Days: rows[0]?.replied ?? 0, skippedCount: skipped, ...summary };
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

async function addAttemptOrdinals<T extends { id: string }>(tenantId: string, campaignId: string, rows: T[]) {
  if (!rows.length) return [];
  const ranks = await prisma.$queryRaw<Array<{ id: string; attempt: bigint }>>(Prisma.sql`
    WITH selected AS (
      SELECT m."id", c."contactId"
      ${campaignAttemptScope(tenantId, campaignId)}
        AND m."id" IN (${Prisma.join(rows.map(({ id }) => id))})
    ), ranked AS (
      SELECT m."id", ${attemptOrdinal} AS attempt
      ${campaignAttemptScope(tenantId, campaignId)}
        AND c."contactId" IN (SELECT "contactId" FROM selected)
    )
    SELECT ranked."id", ranked.attempt
    FROM ranked JOIN selected ON selected."id" = ranked."id"
  `);
  const byId = new Map(ranks.map(({ id, attempt }) => [id, Number(attempt)]));
  return rows.map((row) => ({ ...row, attempt: byId.get(row.id) }));
}

async function readReportAttempts(
  tenantId: string,
  campaignId: string,
  filters: ReportFilters,
  take: number,
  after?: string,
  through?: Date,
) {
  if (filters.attempt === undefined) {
    const where = reportWhere(tenantId, campaignId, filters);
    if (through) where.createdAt = { lte: through };
    const rows = await readAttempts(where, take, after);
    return addAttemptOrdinals(tenantId, campaignId, rows);
  }

  type RankedAttempt = Omit<Awaited<ReturnType<typeof readAttempts>>[number], "conversation"> & {
    attempt: bigint;
    name: string;
    phoneNumber: string;
  };
  const search = filters.search ? `%${filters.search}%` : undefined;
  // Filter after ranking so a failed retry never becomes the first attempt.
  const rows = await prisma.$queryRaw<RankedAttempt[]>(Prisma.sql`
    WITH ranked AS (
      SELECT m."id", m."status", m."createdAt", m."deliveredAt", m."readAt", m."failureReason",
        contact."name", contact."phoneNumber", ${attemptOrdinal} AS attempt
      ${campaignAttemptScope(tenantId, campaignId)}
    )
    SELECT * FROM ranked
    WHERE attempt = ${filters.attempt}
      ${filters.status ? Prisma.sql`AND "status" = ${filters.status}::"MessageStatus"` : Prisma.empty}
      ${search ? Prisma.sql`AND ("name" ILIKE ${search} OR "phoneNumber" LIKE ${search})` : Prisma.empty}
      ${after ? Prisma.sql`AND "id" < ${after}` : Prisma.empty}
      ${through ? Prisma.sql`AND "createdAt" <= (${through}::timestamptz AT TIME ZONE 'UTC')` : Prisma.empty}
    ORDER BY "id" DESC
    LIMIT ${take}
  `);
  return rows.map(({ attempt, name, phoneNumber, ...row }) => ({
    ...row,
    attempt: Number(attempt),
    conversation: { contact: { name, phoneNumber } },
  }));
}

export async function listCampaignReportAttempts(
  tenantId: string,
  campaignId: string,
  filters: ReportFilters & { after?: string },
) {
  const pageSize = 25;
  const rows = await readReportAttempts(tenantId, campaignId, filters, pageSize + 1, filters.after);
  const next = rows.length > pageSize ? rows[pageSize - 1].id : null;
  return { rows: rows.slice(0, pageSize), next };
}

function spreadsheetCell(value: string | null): string {
  // Keep phone numbers as text and prevent spreadsheet formula execution.
  return csvEscape(value && /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? `'${value}` : value);
}

export async function* campaignReportCsv(tenantId: string, campaignId: string, filters: ReportFilters) {
  const batchSize = 1000;
  const through = new Date();
  yield "Contact,Phone,Status,Attempted at (UTC),Delivered at (UTC),Read at (UTC),Failure reason,Attempt\r\n";
  let after: string | undefined;
  for (;;) {
    const rows = await readReportAttempts(tenantId, campaignId, filters, batchSize, after, through);
    if (!rows.length) return;
    yield rows.map((row) => [
      row.conversation.contact.name,
      row.conversation.contact.phoneNumber,
      row.status,
      row.createdAt.toISOString(),
      row.deliveredAt?.toISOString() ?? null,
      row.readAt?.toISOString() ?? null,
      row.failureReason,
      row.attempt?.toString() ?? null,
    ].map(spreadsheetCell).join(",")).join("\r\n") + "\r\n";
    if (rows.length < batchSize) return;
    after = rows[rows.length - 1].id;
  }
}
