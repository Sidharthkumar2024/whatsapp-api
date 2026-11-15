import { beforeEach, describe, expect, it, vi } from "vitest";
import { MessageStatus } from "@nexaflow/shared";
import { campaignReportCsv, findCampaignReport, getCampaignDeliverySummary, listCampaignReportAttempts } from "./campaignReport.service";

const db = vi.hoisted(() => ({
  aggregate: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), queryRaw: vi.fn(),
  messageFind: vi.fn(), groupBy: vi.fn(), skipCount: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    campaign: { aggregate: db.aggregate, findMany: db.findMany, findFirst: db.findFirst },
    message: { findMany: db.messageFind, groupBy: db.groupBy },
    campaignSkip: { count: db.skipCount },
    $queryRaw: db.queryRaw,
  },
}));

const now = new Date("2026-11-14T08:30:00.000Z");
const firstDay = new Date("2026-10-16T00:00:00.000Z");
const campaigns = Array.from({ length: 26 }, (_, index) => ({ id: `campaign-${index}`, createdAt: firstDay }));

beforeEach(() => {
  vi.resetAllMocks();
  db.aggregate.mockResolvedValue({ _sum: { sentCount: 75, deliveredCount: 66, readCount: 30, failedCount: 5 } });
  db.findMany.mockResolvedValue(campaigns);
  db.queryRaw.mockResolvedValue([{ day: "2026-10-16", sent: 4n, delivered: 3n, read: 2n }]);
});

describe("campaign delivery report", () => {
  it("groups all recorded attempts and failures and counts only real pending rows as processing", async () => {
    db.findFirst.mockResolvedValue({ id: "campaign-a", totalContacts: 100, failedCount: 15 });
    db.skipCount.mockResolvedValue(3);
    db.groupBy.mockResolvedValue([
      { failureReason: " Provider rejected ", _count: { _all: 4 } },
      { failureReason: "Provider rejected", _count: { _all: 2 } },
      { failureReason: "   ", _count: { _all: 2 } },
      { failureReason: null, _count: { _all: 1 } },
    ]);
    db.queryRaw.mockImplementation((query) => query.sql.includes("WITH ranked")
      ? [{ attempt: 1n, total: 12n, processing: 1n, sent: 3n, delivered: 2n, read: 1n, failed: 8n },
         { attempt: 2n, total: 4n, processing: 1n, sent: 2n, delivered: 1n, read: 0n, failed: 1n }]
      : [{ replied: 4 }]);
    await expect(findCampaignReport("tenant-a", "campaign-a")).resolves.toMatchObject({
      repliedWithin3Days: 4,
      skippedCount: 3,
      processingCount: 2,
      attemptBreakdown: [
        { attempt: 1, total: 12, processing: 1, sent: 3, delivered: 2, read: 1, failed: 8 },
        { attempt: 2, total: 4, processing: 1, sent: 2, delivered: 1, read: 0, failed: 1 },
      ],
      failureReasons: [{ reason: "Provider rejected", count: 6 }, { reason: null, count: 3 }],
    });
    expect(db.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ campaignId: "campaign-a", campaign: { tenantId: "tenant-a" }, status: "FAILED" }),
    }));
    const [query] = db.queryRaw.mock.calls.find(([query]) => query.sql.includes("WITH ranked"))!;
    expect(query.values).toEqual(["tenant-a", "tenant-a", "tenant-a", "campaign-a"]);
    expect(query.sql).toContain('PARTITION BY c."contactId" ORDER BY m."createdAt", m."id"');
    expect(query.sql).toContain(`COUNT(*) FILTER (WHERE "status" = 'PENDING')`);
  });

  it("adds the full-history ordinal to filtered rows and appends it to the matching CSV", async () => {
    db.messageFind.mockResolvedValue([{
      id: "row-b",
      status: "FAILED",
      createdAt: firstDay,
      deliveredAt: null,
      readAt: null,
      failureReason: "=invalid",
      conversation: { contact: { name: "Example", phoneNumber: "+123" } },
    }]);
    db.queryRaw.mockResolvedValue([{ id: "row-b", attempt: 2n }]);
    const filters = { status: MessageStatus.FAILED, search: "Example" };
    const page = await listCampaignReportAttempts("tenant-a", "campaign-a", { ...filters, after: "later-id" });
    expect(page).toMatchObject({ rows: [{ id: "row-b", attempt: 2 }], next: null });
    expect(db.messageFind).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ status: "FAILED", id: { lt: "later-id" } }),
    }));
    const [rank] = db.queryRaw.mock.calls[0];
    expect(rank.values).toEqual(["tenant-a", "tenant-a", "tenant-a", "campaign-a", "row-b", "tenant-a", "tenant-a", "tenant-a", "campaign-a"]);
    expect(rank.values).not.toContain("FAILED");
    expect(rank.values).not.toContain("Example");
    const csv = [];
    for await (const chunk of campaignReportCsv("tenant-a", "campaign-a", filters)) csv.push(chunk);
    expect(csv[0]).toMatch(/,Failure reason,Attempt\r\n$/);
    expect(csv[1]).toBe("Example,'+123,FAILED,2026-10-16T00:00:00.000Z,,,'=invalid,2\r\n");
  });

  it("filters ranked rows before pagination and uses the same filters for export", async () => {
    const secondAttempt = {
      id: "row-b", attempt: 2n, name: "Example", phoneNumber: "+123", status: "FAILED",
      createdAt: firstDay, deliveredAt: null, readAt: null, failureReason: "Rejected",
    };
    const rows = Array.from({ length: 26 }, (_, index) => ({ ...secondAttempt, id: `row-${index}` }));
    db.queryRaw.mockResolvedValueOnce(rows).mockResolvedValueOnce([rows[25]]).mockResolvedValueOnce([secondAttempt]);
    const filters = { status: MessageStatus.FAILED, search: "Example", attempt: 2 };
    const page = await listCampaignReportAttempts("tenant-a", "campaign-a", filters);
    expect(page.rows).toHaveLength(25);
    expect(page.rows[0]).toMatchObject({ attempt: 2, conversation: { contact: { name: "Example", phoneNumber: "+123" } } });
    expect(page.next).toBe("row-24");
    const nextPage = await listCampaignReportAttempts("tenant-a", "campaign-a", { ...filters, after: page.next! });
    expect(nextPage).toMatchObject({ rows: [{ id: "row-25", attempt: 2 }], next: null });
    const [rank] = db.queryRaw.mock.calls[1];
    const [ranking, filtered] = rank.sql.split("SELECT * FROM ranked");
    expect(ranking).toContain('PARTITION BY c."contactId" ORDER BY m."createdAt", m."id"');
    expect(ranking).toContain('m."direction" = \'OUTBOUND\'');
    expect(filtered).toContain('AND "status" = ?::"MessageStatus"');
    expect(filtered).toContain('AND ("name" ILIKE ? OR "phoneNumber" LIKE ?)');
    expect(filtered).toContain('AND "id" < ?');
    expect(rank.values).toEqual(["tenant-a", "tenant-a", "tenant-a", "campaign-a", 2, "FAILED", "%Example%", "%Example%", "row-24", 26]);

    const csv = [];
    for await (const chunk of campaignReportCsv("tenant-a", "campaign-a", filters)) csv.push(chunk);
    expect(csv[1]).toBe("Example,'+123,FAILED,2026-10-16T00:00:00.000Z,,,Rejected,2\r\n");
    const [exportQuery] = db.queryRaw.mock.calls[2];
    expect(exportQuery.values).toEqual(["tenant-a", "tenant-a", "tenant-a", "campaign-a", 2, "FAILED", "%Example%", "%Example%", expect.any(Date), 1000]);
    expect(db.messageFind).not.toHaveBeenCalled();
  });
});

describe("campaign delivery summary", () => {
  it("returns campaign counters, 30 UTC attempt days and 25 recent campaign rows", async () => {
    const data = await getCampaignDeliverySummary("tenant-a", undefined, now);
    expect(data.totals).toEqual({ sent: 75, delivered: 66, read: 30, failed: 5 });
    expect(data.period).toEqual({ from: firstDay.toISOString(), through: now.toISOString(), timeZone: "UTC" });
    expect(data.days).toHaveLength(30);
    expect(data.days[0]).toEqual({ day: "2026-10-16", sent: 4, delivered: 3, read: 2 });
    expect(data.days[29]).toEqual({ day: "2026-11-14", sent: 0, delivered: 0, read: 0 });
    expect(data.campaigns).toHaveLength(25);
    expect(data.next).toBe("campaign-24");
    expect(db.aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a" } }));
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a" }, take: 26 }));
    const [sql, ...params] = db.queryRaw.mock.calls[0];
    expect(params).toEqual(["tenant-a", "tenant-a", "tenant-a", firstDay, now]);
    expect(sql.join("?")).toContain('AND m."createdAt" >= (?::timestamptz AT TIME ZONE \'UTC\')');
    expect(sql.join("?")).toContain(`m."status" IN ('SENT', 'DELIVERED', 'READ')`);
  });

  it("pages consistently within a tenant and rejects a foreign cursor before fetching reports", async () => {
    db.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(campaigns[24]);
    await expect(getCampaignDeliverySummary("tenant-a", "foreign", now)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.queryRaw).not.toHaveBeenCalled();
    await getCampaignDeliverySummary("tenant-a", "campaign-24", now);
    expect(db.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", id: "campaign-24" } }));
    expect(db.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-a", OR: [{ createdAt: { lt: firstDay } }, { createdAt: firstDay, id: { lt: "campaign-24" } }] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
  });
});
