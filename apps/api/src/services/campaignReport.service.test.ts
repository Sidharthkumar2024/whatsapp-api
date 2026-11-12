import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCampaignDeliverySummary } from "./campaignReport.service";

const db = vi.hoisted(() => ({
  aggregate: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), queryRaw: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  prisma: { campaign: { aggregate: db.aggregate, findMany: db.findMany, findFirst: db.findFirst }, $queryRaw: db.queryRaw },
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
