import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ count: vi.fn(), groupBy: vi.fn(), keys: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { apiRequestLog: { count: m.count, groupBy: m.groupBy }, apiKey: { findMany: m.keys } },
}));

import { getApiMonthUsage, monthStartUtc } from "./apiUsageMonth.service";

describe("monthStartUtc", () => {
  it("starts on the 1st at midnight UTC, across year ends", () => {
    expect(monthStartUtc(new Date("2026-11-27T22:10:00.000Z")).toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(monthStartUtc(new Date("2027-01-01T00:00:00.000Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("getApiMonthUsage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.count.mockImplementation(async ({ where }) => (where.statusCode ? 3 : 120));
    m.groupBy.mockResolvedValue([
      { apiKeyId: "k-shop", _count: { _all: 20 } },
      { apiKeyId: "k-crm", _count: { _all: 100 } },
    ]);
    m.keys.mockResolvedValue([{ id: "k-crm", name: "CRM sync" }, { id: "k-shop", name: "Shop" }]);
  });

  it("counts this month for the tenant only, busiest key first", async () => {
    const usage = await getApiMonthUsage("tenant-a", new Date("2026-11-27T10:00:00.000Z"));
    expect(usage).toEqual({
      since: "2026-11-01T00:00:00.000Z",
      total: 120,
      errors: 3,
      byKey: [{ apiKeyId: "k-crm", name: "CRM sync", count: 100 }, { apiKeyId: "k-shop", name: "Shop", count: 20 }],
    });
    const since = new Date("2026-11-01T00:00:00.000Z");
    expect(m.count).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", createdAt: { gte: since } } });
    expect(m.count).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", createdAt: { gte: since }, statusCode: { gte: 400 } } });
    expect(m.groupBy.mock.calls[0][0].where).toEqual({ tenantId: "tenant-a", createdAt: { gte: since } });
    expect(m.keys).toHaveBeenCalledWith({ where: { tenantId: "tenant-a" }, select: { id: true, name: true } });
  });

  it("leaves out keys that are not in this tenant", async () => {
    m.keys.mockResolvedValue([{ id: "k-shop", name: "Shop" }]);
    const usage = await getApiMonthUsage("tenant-a");
    expect(usage.byKey.map((row) => row.apiKeyId)).toEqual(["k-shop"]);
  });
});
