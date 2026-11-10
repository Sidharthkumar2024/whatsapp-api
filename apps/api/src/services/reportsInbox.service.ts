import { getConversationsReport } from "./reportsConversations.service";
import { csvEscape } from "./analyticsExport.service";

// =====================================================================
// Reports → Inbox. Conversations don't carry a per-channel/inbox FK yet
// (one WhatsApp Cloud inbox per tenant), so this surfaces a single inbox
// row built from the tenant's conversation aggregates. When multi-inbox
// modeling lands, this becomes a real group-by. toInboxRows is pure/tested.
// =====================================================================

const DEFAULT_INBOX_NAME = "WhatsApp Cloud Inbox";

export interface InboxReportRow {
  inboxName: string;
  conversations: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
}

/** Pure: shape a conversation aggregate into the per-inbox row(s). */
export function toInboxRows(
  report: { conversations: number; avgFirstResponseSeconds: number | null; resolutionCount: number },
  inboxName: string = DEFAULT_INBOX_NAME,
): InboxReportRow[] {
  return [
    {
      inboxName,
      conversations: report.conversations,
      avgFirstResponseSeconds: report.avgFirstResponseSeconds,
      resolutionCount: report.resolutionCount,
    },
  ];
}

export async function getInboxReport(tenantId: string, since: Date): Promise<InboxReportRow[]> {
  const report = await getConversationsReport(tenantId, since);
  return toInboxRows(report);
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
