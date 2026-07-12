import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ queryRaw: vi.fn() }));

vi.mock("@nexaflow/db", () => ({
  prisma: { $queryRaw: mocks.queryRaw },
}));

import {
  openWhere,
  unassignedWhere,
  unattendedWhere,
  pendingCount,
} from "./reportsOverview.service";

beforeEach(() => {
  mocks.queryRaw.mockReset();
});

describe("reports overview where-builders", () => {
  it("open = active conversations for the tenant", () => {
    expect(openWhere("t1")).toEqual({ tenantId: "t1", isActive: true });
  });
  it("unassigned = active with no agent", () => {
    expect(unassignedWhere("t1")).toEqual({
      tenantId: "t1",
      isActive: true,
      agentId: null,
    });
  });
  it("unattended = active, has inbound, never replied", () => {
    expect(unattendedWhere("t1")).toEqual({
      tenantId: "t1",
      isActive: true,
      lastInboundAt: { not: null },
      lastOutboundAt: null,
    });
  });
});

describe("pendingCount", () => {
  it("returns the raw count coerced from bigint to number", async () => {
    mocks.queryRaw.mockResolvedValue([{ count: 7n }]);
    await expect(pendingCount("t1")).resolves.toBe(7);
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1);
  });

  it("returns 0 when the query yields no row", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    await expect(pendingCount("t1")).resolves.toBe(0);
  });
});
