// T-034: demo expiry sweep — two-stage lifecycle (suspend, then delete
// after the grace window) and per-tenant failure isolation.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  demoFindMany: vi.fn(),
  tenantUpdate: vi.fn(),
  tenantDelete: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    demoTenant: { findMany: mocks.demoFindMany },
    tenant: { update: mocks.tenantUpdate, delete: mocks.tenantDelete },
    $queryRaw: vi.fn(),
  },
  TenantStatus: { ACTIVE: "ACTIVE", SUSPENDED: "SUSPENDED" },
}));
vi.mock("../lib/queue", () => ({
  getQueueConnection: vi.fn(),
  getDemoExpiryQueue: vi.fn(),
  QueueNames: { DEMO_EXPIRY: "demo-expiry" },
  trackWorker: vi.fn(),
}));

import { sweepExpiredDemos } from "./demoExpiry.service";

const now = new Date("2026-07-07T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenantUpdate.mockResolvedValue({});
  mocks.tenantDelete.mockResolvedValue({});
});

describe("sweepExpiredDemos", () => {
  it("suspends recently-expired demos and deletes long-expired ones", async () => {
    mocks.demoFindMany
      // Stage 1 query: expired within grace, still ACTIVE.
      .mockResolvedValueOnce([{ tenantId: "t-recent" }])
      // Stage 2 query: expired past the grace window.
      .mockResolvedValueOnce([{ tenantId: "t-old" }]);

    const result = await sweepExpiredDemos(now);

    expect(result).toEqual({ suspended: 1, deleted: 1 });
    expect(mocks.tenantUpdate).toHaveBeenCalledWith({
      where: { id: "t-recent" },
      data: { status: "SUSPENDED" },
    });
    expect(mocks.tenantDelete).toHaveBeenCalledWith({ where: { id: "t-old" } });
  });

  it("uses the grace window as the boundary between stages", async () => {
    mocks.demoFindMany.mockResolvedValue([]);
    await sweepExpiredDemos(now);

    const stage1Where = mocks.demoFindMany.mock.calls[0][0].where;
    const stage2Where = mocks.demoFindMany.mock.calls[1][0].where;
    // Stage 1: expiresAt <= now AND > cutoff; stage 2: expiresAt <= cutoff.
    expect(stage1Where.expiresAt.lte).toEqual(now);
    expect(stage1Where.expiresAt.gt).toEqual(stage2Where.expiresAt.lte);
    // Only ACTIVE tenants get suspended (renewed/converted ones don't).
    expect(stage1Where.tenant).toEqual({ status: "ACTIVE" });
  });

  it("continues past a failing tenant", async () => {
    mocks.demoFindMany
      .mockResolvedValueOnce([{ tenantId: "t-a" }, { tenantId: "t-b" }])
      .mockResolvedValueOnce([]);
    mocks.tenantUpdate
      .mockRejectedValueOnce(new Error("db blip"))
      .mockResolvedValueOnce({});

    const result = await sweepExpiredDemos(now);
    expect(result.suspended).toBe(1);
    expect(mocks.tenantUpdate).toHaveBeenCalledTimes(2);
  });
});
