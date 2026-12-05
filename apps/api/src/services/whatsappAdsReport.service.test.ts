import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ actor: vi.fn(), unchanged: vi.fn(), rows: vi.fn(), number: vi.fn(), leads: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { conversation: { findMany: m.rows }, wabaNumber: { findFirst: m.number }, lead: { groupBy: m.leads } } }));
vi.mock("./whatsappAdsAccess.service", () => ({ whatsappAdsActor: m.actor, assertWhatsAppAdsActorUnchanged: m.unchanged, visibleAdsNumber: (actor: { access?: { numberIds?: string[] } }, id: string) => !actor.access?.numberIds?.length || actor.access.numberIds.includes(id) }));
import { aggregateWhatsAppAdRows, getLegacyCtwaReport, getWhatsAppAdsReport, MAX_AD_REPORT_CONVERSATIONS, whatsAppAdsReportCsv, whatsAppAdsReportSchema } from "./whatsappAdsReport.service";
const scope = { tenantId: "tenant-a", userId: "owner" };
const query = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-04T00:00:00.000Z", groupBy: "AD" as const, timeZone: "UTC" };
const row = (change = {}) => ({ id: "conversation-a", contactId: "contact-a", adSourceId: "ad-a", adSourceType: "ad", adSourceUrl: "https://facebook.com/ad-a", adHeadline: "Original ad",
  createdAt: new Date("2026-12-01T23:30:00.000Z"), lastOutboundAt: new Date("2026-12-02T01:00:00.000Z"), lastInboundAt: new Date("2026-12-02T02:00:00.000Z"), ...change });
beforeEach(() => { vi.clearAllMocks(); m.actor.mockResolvedValue({ role: "BUSINESS_ADMIN", conditions: [], canReadDeals: true, access: null }); m.rows.mockResolvedValue([row()]); m.leads.mockResolvedValue([{ contactId: "contact-a" }]); m.number.mockResolvedValue({ id: "number-a", isPrimary: true, phoneNumberId: "12345" }); });

describe("first-snapshot WhatsApp Ads reporting", () => {
  it("counts unique contacts, recorded business replies and precisely defined latest customer turns", () => {
    const rows = [row(), row({ id: "conversation-b", lastInboundAt: new Date("2026-12-01T01:00:00Z") }), row({ id: "conversation-c", contactId: "contact-b", lastOutboundAt: null })];
    expect(aggregateWhatsAppAdRows(rows, query, new Set(["contact-a"]))[0]).toMatchObject({ conversations: 3, uniqueContacts: 2, businessReplied: 2, latestCustomerResponse: 1, wonContacts: 1, cost: null });
  });
  it("groups days in the chosen valid time zone", () => {
    expect(aggregateWhatsAppAdRows([row()], { groupBy: "DAY", timeZone: "UTC" }, null)[0]).toMatchObject({ key: "2026-12-01", wonContacts: null });
    expect(aggregateWhatsAppAdRows([row()], { groupBy: "DAY", timeZone: "Asia/Kolkata" }, null)[0].key).toBe("2026-12-02");
  });
  it("never invents placement from a Facebook or Instagram URL", () => {
    const rows = [row(), row({ id: "b", adSourceId: "ad-b", adSourceUrl: "https://instagram.com/p/fixture" })];
    expect(aggregateWhatsAppAdRows(rows, { groupBy: "PLATFORM", timeZone: "UTC" }, null)).toEqual([expect.objectContaining({ key: "unknown", label: "Unknown platform", conversations: 2, adSourceId: null, adSourceUrl: null, cost: null })]);
  });
  it("uses exclusive upper dates and composes caller assignment with the exact primary fallback", async () => {
    m.actor.mockResolvedValue({ role: "TEAM_LEAD", conditions: [{ agentId: "owner" }, { OR: [{ wabaNumberId: { in: ["number-a"] } }] }], canReadDeals: false, access: { numberIds: ["number-a"] } });
    const result = await getWhatsAppAdsReport(scope, { ...query, wabaNumberId: "number-a" });
    expect(m.rows).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-a", channel: "WHATSAPP", contact: { tenantId: "tenant-a" }, createdAt: { gte: new Date(query.from), lt: new Date(query.to) },
      AND: [{ agentId: "owner" }, { OR: [{ wabaNumberId: { in: ["number-a"] } }] }, { OR: [{ wabaNumberId: "number-a" }, { wabaNumberId: null, tenant: { wabaPhoneNumber: "12345", wabaNumbers: { some: { id: "number-a", isPrimary: true } } } }] }] }), take: MAX_AD_REPORT_CONVERSATIONS + 1 }));
    expect(result.rows[0].wonContacts).toBeNull(); expect(m.leads).not.toHaveBeenCalled();
  });
  it("denies an unavailable or role-hidden selected number before reading conversations", async () => {
    m.actor.mockResolvedValue({ conditions: [], access: { numberIds: ["number-b"] } });
    await expect(getWhatsAppAdsReport(scope, { ...query, wabaNumberId: "number-a" })).rejects.toMatchObject({ statusCode: 404 }); expect(m.rows).not.toHaveBeenCalled();
  });
  it("refuses oversized snapshots without returning partial totals", async () => {
    m.rows.mockResolvedValue(Array.from({ length: MAX_AD_REPORT_CONVERSATIONS + 1 }, () => row()));
    await expect(getWhatsAppAdsReport(scope, query)).rejects.toMatchObject({ statusCode: 422 }); expect(m.leads).not.toHaveBeenCalled();
  });
  it("reads won-contact facts only inside the visible contacts and same member/team scope", async () => {
    m.actor.mockResolvedValue({ role: "TEAM_LEAD", conditions: [], canReadDeals: true, access: { chatScope: "team", teamId: "team-a" } });
    await getWhatsAppAdsReport(scope, query);
    expect(m.leads).toHaveBeenCalledWith({ by: ["contactId"], where: { tenantId: "tenant-a", contactId: { in: ["contact-a"] }, status: "CLOSED_WON", OR: [{ assigneeId: "owner" }, { teamId: "team-a" }] } });
  });
  it("CSV uses the identical scoped report and neutralizes spreadsheet formulas", async () => {
    m.rows.mockResolvedValue([row({ adHeadline: "=IMPORTXML(unsafe)", adSourceUrl: "javascript:alert(1)" })]);
    const report = await getWhatsAppAdsReport(scope, query, true); const csv = whatsAppAdsReportCsv(report);
    expect(m.actor).toHaveBeenCalledWith(scope, "export"); expect(csv).toContain("'=IMPORTXML(unsafe)"); expect(csv).toContain(query.from); expect(csv).toContain(query.to); expect(csv).toContain("CONVERSATION_FIRST_SNAPSHOT"); expect(report.rows[0].adSourceUrl).toBeNull();
  });
  it("keeps the existing CTWA response shape and engaged meaning", async () => {
    const result = await getLegacyCtwaReport(scope, 30);
    expect(Object.keys(result).sort()).toEqual(["ads", "sinceDays", "totalAds", "totalConversations"]);
    expect(result).toMatchObject({ sinceDays: 30, totalAds: 1, totalConversations: 1, ads: [expect.objectContaining({ adSourceId: "ad-a", engaged: 1, uniqueContacts: 1 })] });
    expect(Object.keys(result.ads[0]).sort()).toEqual(["adHeadline", "adSourceId", "adSourceType", "adSourceUrl", "conversations", "engaged", "firstSeen", "lastSeen", "uniqueContacts"].sort());
  });
  it.each([
    { ...query, from: query.to }, { ...query, to: "2028-01-01T00:00:00Z" }, { ...query, timeZone: "Not/AZone" }, { ...query, groupBy: "FACEBOOK" },
  ])("rejects invalid ranges/grouping before any query %#", input => {
    expect(whatsAppAdsReportSchema.safeParse(input).success).toBe(false);
  });
});
