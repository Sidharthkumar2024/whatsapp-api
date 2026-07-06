// Per-user feature overrides — resolution rules: overrides only
// restrict, expiry is honored, and true/null removes the block.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  overrideFindMany: vi.fn(),
  overrideDeleteMany: vi.fn(),
  overrideUpsert: vi.fn(),
  productAccess: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.tenantFindUnique },
    userFeatureOverride: {
      findMany: mocks.overrideFindMany,
      deleteMany: mocks.overrideDeleteMany,
      upsert: mocks.overrideUpsert,
    },
  },
}));
vi.mock("./productAccess.service", () => ({
  getTenantProductFeatureAccess: mocks.productAccess,
}));

import {
  getUserFeatures,
  setUserFeatureOverride,
} from "./features.service";

beforeEach(() => {
  vi.clearAllMocks();
  // Tenant has aiStudio disabled at tenant level, everything else default-on.
  mocks.tenantFindUnique.mockResolvedValue({
    featuresEnabled: JSON.stringify({ aiStudio: false }),
  });
  mocks.productAccess.mockResolvedValue({});
  mocks.overrideFindMany.mockResolvedValue([]);
});

describe("getUserFeatures", () => {
  it("inherits tenant flags when the user has no overrides", async () => {
    const flags = await getUserFeatures("t1", "u1");
    expect(flags.aiStudio).toBe(false); // tenant-disabled
    expect(flags.campaigns).toBe(true); // default-on
  });

  it("applies a user block on top of tenant-enabled features", async () => {
    mocks.overrideFindMany.mockResolvedValue([
      { featureKey: "campaigns", enabled: false, reason: null, expiresAt: null },
    ]);
    const flags = await getUserFeatures("t1", "u1");
    expect(flags.campaigns).toBe(false);
    expect(flags.flows).toBe(true); // untouched
  });

  it("ignores expired overrides", async () => {
    mocks.overrideFindMany.mockResolvedValue([
      {
        featureKey: "campaigns",
        enabled: false,
        reason: null,
        expiresAt: new Date(Date.now() - 60_000),
      },
    ]);
    const flags = await getUserFeatures("t1", "u1");
    expect(flags.campaigns).toBe(true);
  });

  it("never grants a tenant-disabled feature", async () => {
    // Even a (legacy) enabled=true row can't turn on what the tenant lacks.
    mocks.overrideFindMany.mockResolvedValue([
      { featureKey: "aiStudio", enabled: true, reason: null, expiresAt: null },
    ]);
    const flags = await getUserFeatures("t1", "u1");
    expect(flags.aiStudio).toBe(false);
  });
});

describe("setUserFeatureOverride", () => {
  it("stores an explicit block", async () => {
    await setUserFeatureOverride({
      tenantId: "t1",
      userId: "u1",
      featureKey: "campaigns",
      enabled: false,
      reason: "training period",
    });
    expect(mocks.overrideUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          featureKey: "campaigns",
          enabled: false,
          reason: "training period",
        }),
      }),
    );
  });

  it("removes the row when restoring inherit (true or null)", async () => {
    await setUserFeatureOverride({
      tenantId: "t1",
      userId: "u1",
      featureKey: "campaigns",
      enabled: true,
    });
    await setUserFeatureOverride({
      tenantId: "t1",
      userId: "u1",
      featureKey: "campaigns",
      enabled: null,
    });
    expect(mocks.overrideDeleteMany).toHaveBeenCalledTimes(2);
    expect(mocks.overrideUpsert).not.toHaveBeenCalled();
  });
});
