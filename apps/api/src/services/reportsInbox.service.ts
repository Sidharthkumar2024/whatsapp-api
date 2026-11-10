import { prisma, type ConversationChannel, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { roundAvgSeconds } from "./reportsConversations.service";
import { csvEscape } from "./analyticsExport.service";

const channelInboxNames: Record<ConversationChannel, string> = {
  WHATSAPP: "WhatsApp Cloud Inbox",
  INSTAGRAM: "Instagram Inbox",
  FACEBOOK: "Facebook Inbox",
  WEBCHAT: "Web Chat Inbox",
};

export interface InboxReportRow {
  inboxId: string;
  wabaNumberId?: string;
  inboxName: string;
  conversations: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
}

export async function getInboxReport(
  tenantId: string,
  since: Date,
  wabaNumberId?: string,
): Promise<InboxReportRow[]> {
  const numbers = await prisma.wabaNumber.findMany({
    where: { tenantId, ...(wabaNumberId ? { id: wabaNumberId } : {}) },
    select: { id: true, label: true, displayPhoneNumber: true, phoneNumberId: true, isPrimary: true },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const numbersById = new Map(numbers.map((number) => [number.id, number]));
  const primary = numbers.find((number) => number.isPrimary);
  const scope: Prisma.ConversationWhereInput = { tenantId };
  if (wabaNumberId) {
    const number = numbersById.get(wabaNumberId);
    if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
    scope.channel = "WHATSAPP";
    if (number.isPrimary) scope.OR = [{ wabaNumberId: number.id }, { wabaNumberId: null }];
    else scope.wabaNumberId = number.id;
  }

  const [started, resolved] = await Promise.all([
    prisma.conversation.groupBy({
      by: ["channel", "wabaNumberId"],
      where: { ...scope, createdAt: { gte: since } },
      _count: { _all: true, firstResponseSeconds: true },
      _sum: { firstResponseSeconds: true },
    }),
    prisma.conversation.groupBy({
      by: ["channel", "wabaNumberId"],
      where: { ...scope, isActive: false, updatedAt: { gte: since } },
      _count: { _all: true },
    }),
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
      const numberName = number && [number.label?.trim(), number.displayPhoneNumber?.trim()].filter(Boolean).join(" · ");
      row = {
        report: {
          inboxId,
          ...(number ? { wabaNumberId: number.id } : {}),
          inboxName: numberName || number?.phoneNumberId || channelInboxNames[channel],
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

  return Array.from(rows.values(), ({ report, firstResponseCount, firstResponseSecondsSum }) => ({
    ...report,
    avgFirstResponseSeconds: roundAvgSeconds(firstResponseCount ? firstResponseSecondsSum / firstResponseCount : null),
  }));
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
