import { Prisma, prisma, type ConversationChannel } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { maskPhone, maskPhoneLabel } from "../middleware/privacy";
import { conversationAssignmentScope, type ChatAccess } from "./conversationAccess";
import { roundAvgSeconds } from "./reportsConversations.service";
import { csvEscape } from "./analyticsExport.service";

const channelInboxNames: Record<ConversationChannel, string> = {
  WHATSAPP: "WhatsApp Cloud Inbox",
  INSTAGRAM: "Instagram Inbox",
  FACEBOOK: "Facebook Inbox",
  WEBCHAT: "Web Chat Inbox",
  TELEGRAM: "Telegram Inbox",
};

export interface InboxReportRow {
  inboxId: string;
  wabaNumberId?: string;
  inboxName: string;
  conversations: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
}

type ReportAccess = ChatAccess & { maskPhone: boolean };
type ReportOptions = { userId?: string; access?: ReportAccess | null; through?: Date; includeActivity?: boolean };
type HourlyCount = { weekday: number; hour: number; received: bigint };

function inboxTrafficScope(tenantId: string, selectedNumber: { id: string; isPrimary: boolean } | undefined, options: ReportOptions) {
  const { access, userId } = options;
  const clauses = [Prisma.sql`c."tenantId" = ${tenantId}`];
  if (selectedNumber) {
    clauses.push(Prisma.sql`c."channel" = 'WHATSAPP'`);
    clauses.push(selectedNumber.isPrimary
      ? Prisma.sql`(c."wabaNumberId" = ${selectedNumber.id} OR c."wabaNumberId" IS NULL)`
      : Prisma.sql`c."wabaNumberId" = ${selectedNumber.id}`);
  }
  if (access?.chatScope === "assigned" || (access?.chatScope === "team" && !access.teamId)) {
    clauses.push(Prisma.sql`c."agentId" = ${userId ?? ""}`);
  } else if (access?.chatScope === "team") {
    clauses.push(Prisma.sql`(c."agentId" = ${userId ?? ""} OR c."teamId" = ${access.teamId})`);
  }
  const allowedNumbers = access?.numberIds ?? [];
  if (allowedNumbers.length) {
    clauses.push(Prisma.sql`c."channel" <> 'TELEGRAM'`);
    clauses.push(Prisma.sql`(c."wabaNumberId" IN (${Prisma.join(allowedNumbers)})
      OR (c."wabaNumberId" IS NULL AND EXISTS (
        SELECT 1 FROM "WabaNumber" n WHERE n."tenantId" = ${tenantId} AND n."isPrimary"
          AND n."id" IN (${Prisma.join(allowedNumbers)})
      )))`);
  }
  return Prisma.join(clauses, " AND ");
}

export async function getInboxReport(
  tenantId: string,
  since: Date,
  wabaNumberId?: string,
  options: ReportOptions = {},
) {
  const { access, userId, through = new Date(), includeActivity = false } = options;
  const allowedNumbers = access?.numberIds ?? [];
  if (wabaNumberId && allowedNumbers.length && !allowedNumbers.includes(wabaNumberId)) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
  }
  const numbers = await prisma.wabaNumber.findMany({
    where: { tenantId, ...(wabaNumberId ? { id: wabaNumberId } : allowedNumbers.length ? { id: { in: allowedNumbers } } : {}) },
    select: { id: true, label: true, displayPhoneNumber: true, phoneNumberId: true, isPrimary: true },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const numbersById = new Map(numbers.map((number) => [number.id, number]));
  const primary = numbers.find((number) => number.isPrimary);
  const scope: Prisma.ConversationWhereInput = { tenantId, ...conversationAssignmentScope(undefined, userId, access) };
  const selectedNumber = wabaNumberId ? numbersById.get(wabaNumberId) : undefined;
  if (wabaNumberId) {
    if (!selectedNumber) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
    scope.channel = "WHATSAPP";
    if (selectedNumber.isPrimary) scope.OR = [{ wabaNumberId: selectedNumber.id }, { wabaNumberId: null }];
    else scope.wabaNumberId = selectedNumber.id;
  }

  const window = { gte: since, lt: through };
  const [started, resolved, hourly] = await Promise.all([
    prisma.conversation.groupBy({
      by: ["channel", "wabaNumberId"],
      where: { ...scope, createdAt: window },
      _count: { _all: true, firstResponseSeconds: true },
      _sum: { firstResponseSeconds: true },
    }),
    prisma.conversation.groupBy({
      by: ["channel", "wabaNumberId"],
      where: { ...scope, isActive: false, updatedAt: window },
      _count: { _all: true },
    }),
    includeActivity ? prisma.$queryRaw<HourlyCount[]>`
      SELECT EXTRACT(ISODOW FROM m."createdAt")::int AS weekday,
        EXTRACT(HOUR FROM m."createdAt")::int AS hour, COUNT(*) AS received
      FROM "Message" m JOIN "Conversation" c ON c."id" = m."conversationId"
      WHERE ${inboxTrafficScope(tenantId, selectedNumber, options)}
        AND m."direction" = 'INBOUND' AND NOT m."hiddenInInbox"
        AND m."createdAt" >= (${since}::timestamptz AT TIME ZONE 'UTC')
        AND m."createdAt" < (${through}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY 1, 2 ORDER BY 1, 2
    ` : Promise.resolve(null),
  ]);

  const rows = new Map<string, {
    report: InboxReportRow;
    firstResponseSecondsSum: number;
    firstResponseCount: number;
  }>();

  function rowFor(channel: ConversationChannel, numberId: string | null) {
    // Legacy WhatsApp conversations with no binding belong to the primary inbox.
    const number = channel === "WHATSAPP" ? (numberId ? numbersById.get(numberId) : primary) : undefined;
    const inboxId = number ? `${channel}:${number.id}` : channel;
    let row = rows.get(inboxId);
    if (!row) {
      const label = number?.label?.trim();
      const phone = number?.displayPhoneNumber?.trim();
      const numberName = [
        label && (access?.maskPhone ? maskPhoneLabel(label) : label),
        phone && (access?.maskPhone ? maskPhone(phone) : phone),
      ].filter(Boolean).join(" · ");
      row = {
        report: {
          inboxId,
          ...(number ? { wabaNumberId: number.id } : {}),
          inboxName: numberName || (!access?.maskPhone && number?.phoneNumberId) || channelInboxNames[channel],
          conversations: 0,
          avgFirstResponseSeconds: null,
          resolutionCount: 0,
        },
        firstResponseSecondsSum: 0,
        firstResponseCount: 0,
      };
      rows.set(inboxId, row);
    }
    return row;
  }

  for (const number of numbers) rowFor("WHATSAPP", number.id);
  for (const group of started) {
    const row = rowFor(group.channel, group.wabaNumberId);
    row.report.conversations += group._count._all;
    row.firstResponseCount += group._count.firstResponseSeconds;
    row.firstResponseSecondsSum += group._sum.firstResponseSeconds ?? 0;
  }
  for (const group of resolved) {
    rowFor(group.channel, group.wabaNumberId).report.resolutionCount += group._count._all;
  }
  if (rows.size === 0) rowFor("WHATSAPP", null);

  const reportRows = Array.from(rows.values(), ({ report, firstResponseCount, firstResponseSecondsSum }) => ({
    ...report,
    avgFirstResponseSeconds: roundAvgSeconds(firstResponseCount ? firstResponseSecondsSum / firstResponseCount : null),
  }));
  return {
    rows: reportRows,
    hourlyActivity: hourly ? {
      timeZone: "UTC" as const,
      counts: hourly.map(({ weekday, hour, received }) => ({ weekday, hour, received: Number(received) })),
    } : undefined,
  };
}

export function inboxReportToCsv(rows: InboxReportRow[]): string {
  const lines = ["Inbox,No. of conversations,Avg First Response (seconds),Resolution Count"];
  for (const row of rows) {
    const name = /^(?:\s*[=+@-]|[\t\r\n])/.test(row.inboxName) ? `'${row.inboxName}` : row.inboxName;
    lines.push([
      name, row.conversations, row.avgFirstResponseSeconds, row.resolutionCount,
    ].map(csvEscape).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
