import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { csvEscape } from "./analyticsExport.service";
import { assertWhatsAppAdsActorUnchanged, visibleAdsNumber, whatsappAdsActor, type WhatsAppAdsActor, type WhatsAppAdsScope } from "./whatsappAdsAccess.service";

export const MAX_AD_REPORT_CONVERSATIONS = 10_000;
const DAY_MS = 86_400_000;
function validTimeZone(value: string) { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }
export const whatsAppAdsReportSchema = z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }),
  groupBy: z.enum(["AD", "DAY", "PLATFORM"]).default("AD"), wabaNumberId: z.string().trim().min(1).max(64).optional(),
  timeZone: z.string().min(1).max(100).refine(validTimeZone, "Choose a valid time zone.").default("UTC") }).strict().refine(value => {
    const span = Date.parse(value.to) - Date.parse(value.from); return span > 0 && span <= 366 * DAY_MS;
  }, "Choose a positive date range of at most 366 days.");
export type WhatsAppAdsReportQuery = z.infer<typeof whatsAppAdsReportSchema>;
const attribution = "CONVERSATION_FIRST_SNAPSHOT" as const;
const reportNote = "Saved first-attribution snapshot, dated by conversation creation. Legacy unbound chats belong to the current primary number. This is not a count of repeated ad clicks. Business replies include recorded human or bot replies; latest customer response means the latest inbound is after the latest outbound. Won contacts reflect current associated CRM deals, not ad-caused sales. Placement and ad spend are not recorded.";

interface AttributionRow { id: string; contactId: string; adSourceId: string | null; adSourceType: string | null; adSourceUrl: string | null; adHeadline: string | null; createdAt: Date; lastOutboundAt: Date | null; lastInboundAt: Date | null }
function safeSourceLink(value: string | null) {
  try { const url = new URL(value ?? ""); return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2048 ? url.href : null; } catch { return null; }
}
function leadAccess(scope: WhatsAppAdsScope, actor: WhatsAppAdsActor): Prisma.LeadWhereInput {
  if (actor.role === "AGENT" || actor.access?.chatScope === "assigned") return { assigneeId: scope.userId };
  if (actor.access?.chatScope === "team") return actor.access.teamId ? { OR: [{ assigneeId: scope.userId }, { teamId: actor.access.teamId }] } : { assigneeId: scope.userId };
  return {};
}
export function aggregateWhatsAppAdRows(rows: AttributionRow[], query: Pick<WhatsAppAdsReportQuery, "groupBy" | "timeZone">, won: Set<string> | null) {
  const formatter = new Intl.DateTimeFormat("en", { timeZone: query.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const day = (date: Date) => { const parts = formatter.formatToParts(date); return ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-"); };
  const groups = new Map<string, { key: string; label: string; adSourceId: string | null; adHeadline: string | null; adSourceType: string | null; adSourceUrl: string | null;
    conversations: number; contacts: Set<string>; businessReplied: number; latestCustomerResponse: number; won: Set<string>; firstSeen: Date; lastSeen: Date }>();
  for (const row of rows) {
    const adId = row.adSourceId?.trim() || null;
    const key = query.groupBy === "DAY" ? day(row.createdAt) : query.groupBy === "PLATFORM" ? "unknown" : adId ?? "unknown";
    let group = groups.get(key);
    if (!group) {
      group = { key, label: query.groupBy === "DAY" ? key : query.groupBy === "PLATFORM" ? "Unknown platform" : row.adHeadline?.slice(0, 500) || adId || "Unknown ad or post",
        adSourceId: query.groupBy === "AD" ? adId : null, adHeadline: query.groupBy === "AD" ? row.adHeadline?.slice(0, 500) ?? null : null,
        adSourceType: query.groupBy === "AD" ? row.adSourceType?.slice(0, 32) ?? null : null, adSourceUrl: query.groupBy === "AD" ? safeSourceLink(row.adSourceUrl) : null,
        conversations: 0, contacts: new Set(), businessReplied: 0, latestCustomerResponse: 0, won: new Set(), firstSeen: row.createdAt, lastSeen: row.createdAt };
      groups.set(key, group);
    }
    group.conversations += 1; group.contacts.add(row.contactId);
    if (row.lastOutboundAt) group.businessReplied += 1;
    if (row.lastOutboundAt && row.lastInboundAt && row.lastInboundAt > row.lastOutboundAt) group.latestCustomerResponse += 1;
    if (won?.has(row.contactId)) group.won.add(row.contactId);
    if (row.createdAt < group.firstSeen) group.firstSeen = row.createdAt;
    if (row.createdAt > group.lastSeen) group.lastSeen = row.createdAt;
  }
  return [...groups.values()].map(group => ({ key: group.key, label: group.label, adSourceId: group.adSourceId, adHeadline: group.adHeadline,
    adSourceType: group.adSourceType, adSourceUrl: group.adSourceUrl, conversations: group.conversations, uniqueContacts: group.contacts.size,
    businessReplied: group.businessReplied, latestCustomerResponse: group.latestCustomerResponse, wonContacts: won ? group.won.size : null,
    cost: null, firstSeen: group.firstSeen, lastSeen: group.lastSeen })).sort((a, b) => query.groupBy === "DAY" ? a.key.localeCompare(b.key) : b.conversations - a.conversations || a.key.localeCompare(b.key));
}
export async function getWhatsAppAdsReport(scope: WhatsAppAdsScope, input: WhatsAppAdsReportQuery, exporting = false) {
  const query = whatsAppAdsReportSchema.parse(input);
  const actor = await whatsappAdsActor(scope, exporting ? "export" : "read");
  const conditions: Prisma.ConversationWhereInput[] = [...actor.conditions];
  if (query.wabaNumberId) {
    const number = await prisma.wabaNumber.findFirst({ where: { id: query.wabaNumberId, tenantId: scope.tenantId }, select: { id: true, phoneNumberId: true, isPrimary: true } });
    if (!number || !visibleAdsNumber(actor, number.id)) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
    conditions.push(number.isPrimary ? { OR: [{ wabaNumberId: number.id }, { wabaNumberId: null, tenant: { wabaPhoneNumber: number.phoneNumberId,
      wabaNumbers: { some: { id: number.id, isPrimary: true } } } }] } : { wabaNumberId: number.id });
  }
  const rows = await prisma.conversation.findMany({
    where: { tenantId: scope.tenantId, channel: "WHATSAPP", contact: { tenantId: scope.tenantId }, createdAt: { gte: new Date(query.from), lt: new Date(query.to) },
      OR: [{ adSourceId: { not: null } }, { ctwaClid: { not: null } }], AND: conditions },
    select: { id: true, contactId: true, adSourceId: true, adSourceType: true, adSourceUrl: true, adHeadline: true, createdAt: true, lastOutboundAt: true, lastInboundAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: MAX_AD_REPORT_CONVERSATIONS + 1,
  });
  if (rows.length > MAX_AD_REPORT_CONVERSATIONS) throw new ApiError(ErrorCodes.BAD_REQUEST, 422, "This report has more than 10,000 conversations. Narrow the dates or choose one WhatsApp number; no partial totals were returned.");
  const won = actor.canReadDeals && rows.length ? await prisma.lead.groupBy({ by: ["contactId"], where: { tenantId: scope.tenantId,
    contactId: { in: [...new Set(rows.map(row => row.contactId))] }, status: "CLOSED_WON", ...leadAccess(scope, actor) } }) : [];
  await assertWhatsAppAdsActorUnchanged(scope, actor, exporting ? "export" : "read");
  return { from: query.from, to: query.to, timeZone: query.timeZone, groupBy: query.groupBy, attribution,
    totalConversations: rows.length, totalUniqueContacts: new Set(rows.map(row => row.contactId)).size,
    rows: aggregateWhatsAppAdRows(rows, query, actor.canReadDeals ? new Set(won.map(row => row.contactId)) : null),
    capabilities: { platformBreakdown: false, spend: false, wonContacts: actor.canReadDeals }, note: reportNote };
}
export function whatsAppAdsReportCsv(report: Awaited<ReturnType<typeof getWhatsAppAdsReport>>) {
  const cell = (value: string | number | null) => { const raw = value == null ? "" : String(value); return csvEscape(/^(?:\s*[=+@-]|[\t\r\n])/.test(raw) ? `'${raw}` : raw); };
  const head = ["Group", "Label", "Ad ID", "Source type", "Conversations", "Unique contacts", "Business replied", "Latest customer response", "Won-deal contacts", "Ad cost", "First conversation", "Last conversation", "From inclusive", "To exclusive", "Time zone", "Attribution"];
  const rows = report.rows.map(row => [row.key, row.label, row.adSourceId, row.adSourceType, row.conversations, row.uniqueContacts, row.businessReplied,
    row.latestCustomerResponse, row.wonContacts, null, row.firstSeen.toISOString(), row.lastSeen.toISOString(), report.from, report.to, report.timeZone, report.attribution]);
  return [head.map(cell).join(","), ...rows.map(row => row.map(cell).join(","))].join("\r\n") + "\r\n";
}
export async function getLegacyCtwaReport(scope: WhatsAppAdsScope, sinceDays: number) {
  const to = new Date(); const report = await getWhatsAppAdsReport(scope, { from: new Date(to.getTime() - sinceDays * DAY_MS).toISOString(), to: to.toISOString(), groupBy: "AD", timeZone: "UTC" });
  return { sinceDays, totalConversations: report.totalConversations, totalAds: report.rows.length, ads: report.rows.map(row => ({
    adSourceId: row.adSourceId ?? "unknown", adSourceType: row.adSourceType, adSourceUrl: row.adSourceUrl, adHeadline: row.adHeadline,
    conversations: row.conversations, uniqueContacts: row.uniqueContacts, engaged: row.businessReplied, firstSeen: row.firstSeen, lastSeen: row.lastSeen,
  })) };
}
