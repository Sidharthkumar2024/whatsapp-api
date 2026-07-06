// GMB auto-sync worker — sweep resilience (per-location failures don't
// stall the fleet) and lastSyncedAt stamping.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  locationFindMany: vi.fn(),
  locationUpdate: vi.fn(),
  syncReviews: vi.fn(),
  syncInsights: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    gmbLocation: {
      findMany: mocks.locationFindMany,
      update: mocks.locationUpdate,
    },
    $queryRaw: vi.fn(),
  },
  GmbLocationStatus: { CONNECTED: "CONNECTED" },
}));
vi.mock("../lib/queue", () => ({
  getQueueConnection: vi.fn(),
  getGmbPostPublisherQueue: vi.fn(),
  trackWorker: vi.fn(),
}));
vi.mock("./gmbGoogle.service", () => ({
  syncGoogleReviewsForLocation: mocks.syncReviews,
  syncGoogleInsightsForLocation: mocks.syncInsights,
}));

import { sweepGmbAutoSync } from "./gmbAutoSync.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locationUpdate.mockResolvedValue({});
  mocks.syncReviews.mockResolvedValue({ imported: 1, updated: 0 });
  mocks.syncInsights.mockResolvedValue({ mapsViews: 10 });
});

describe("sweepGmbAutoSync", () => {
  it("syncs reviews + insights for every connected location", async () => {
    mocks.locationFindMany.mockResolvedValue([
      { id: "loc-1", tenantId: "t1" },
      { id: "loc-2", tenantId: "t2" },
    ]);

    const summary = await sweepGmbAutoSync();

    expect(summary).toEqual({
      locations: 2,
      reviewsSynced: 2,
      insightsSynced: 2,
      failed: 0,
    });
    expect(mocks.syncReviews).toHaveBeenCalledWith("t1", "loc-1");
    expect(mocks.syncInsights).toHaveBeenCalledWith("t2", "loc-2");
    // Success stamps lastSyncedAt.
    expect(mocks.locationUpdate).toHaveBeenCalledTimes(2);
  });

  it("continues past a failing location", async () => {
    mocks.locationFindMany.mockResolvedValue([
      { id: "loc-bad", tenantId: "t1" },
      { id: "loc-good", tenantId: "t1" },
    ]);
    mocks.syncReviews
      .mockRejectedValueOnce(new Error("invalid_grant"))
      .mockResolvedValueOnce({ imported: 0, updated: 3 });
    mocks.syncInsights
      .mockRejectedValueOnce(new Error("invalid_grant"))
      .mockResolvedValueOnce({ mapsViews: 5 });

    const summary = await sweepGmbAutoSync();

    expect(summary.failed).toBe(1);
    expect(summary.reviewsSynced).toBe(1);
    expect(summary.insightsSynced).toBe(1);
    // Only the good location gets stamped.
    expect(mocks.locationUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.locationUpdate.mock.calls[0][0].where).toEqual({
      id: "loc-good",
    });
  });

  it("only targets connected locations with credentials", async () => {
    mocks.locationFindMany.mockResolvedValue([]);
    await sweepGmbAutoSync();
    expect(mocks.locationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "CONNECTED",
          secretId: { not: null },
          placeId: { not: null },
        },
      }),
    );
  });
});
