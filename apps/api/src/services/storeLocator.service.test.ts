import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: { gmbLocation: { findMany: mocks.findMany } },
  };
});

import { getPublicStores, haversineKm } from "./storeLocator.service";

function loc(over: Partial<Record<string, unknown>>) {
  return {
    id: "id",
    name: "Store",
    storeCode: null,
    phone: null,
    website: null,
    primaryCategory: null,
    addressLine: null,
    city: null,
    region: null,
    postalCode: null,
    country: null,
    latitude: null,
    longitude: null,
    rating: null,
    reviewCount: 0,
    placeId: null,
    ...over,
  };
}

beforeEach(() => {
  mocks.findMany.mockReset();
});

describe("haversineKm", () => {
  it("is ~0 for identical points", () => {
    expect(haversineKm(12.97, 77.59, 12.97, 77.59)).toBeCloseTo(0, 5);
  });

  it("matches a known distance (Bangalore → Mumbai ≈ 840 km)", () => {
    const d = haversineKm(12.9716, 77.5946, 19.076, 72.8777);
    expect(d).toBeGreaterThan(800);
    expect(d).toBeLessThan(880);
  });
});

describe("getPublicStores", () => {
  it("projects to a public view and only exposes safe fields", async () => {
    mocks.findMany.mockResolvedValue([
      loc({ id: "a", name: "Downtown", city: "Bengaluru", placeId: "PID1", rating: 4.5, reviewCount: 30 }),
    ]);
    const [view] = await getPublicStores("t1");
    expect(view).toMatchObject({
      id: "a",
      name: "Downtown",
      address: { city: "Bengaluru" },
      rating: 4.5,
      reviewCount: 30,
      distanceKm: null,
    });
    expect(view.mapsUrl).toContain("query_place_id=PID1");
    // No internal fields leak.
    expect(view).not.toHaveProperty("tenantId");
    expect(view).not.toHaveProperty("secretId");
    expect(view).not.toHaveProperty("status");
  });

  it("scopes the query to the tenant and CONNECTED status", async () => {
    mocks.findMany.mockResolvedValue([]);
    await getPublicStores("tenant-42");
    const arg = mocks.findMany.mock.calls[0][0];
    expect(arg.where.tenantId).toBe("tenant-42");
    expect(arg.where.status).toBe("CONNECTED");
  });

  it("sorts nearest-first and sinks coordinate-less stores to the bottom", async () => {
    mocks.findMany.mockResolvedValue([
      loc({ id: "far", name: "Far", latitude: 19.076, longitude: 72.8777 }),
      loc({ id: "near", name: "Near", latitude: 12.98, longitude: 77.6 }),
      loc({ id: "nogeo", name: "NoGeo", latitude: null, longitude: null }),
    ]);
    const views = await getPublicStores("t1", { lat: 12.9716, lng: 77.5946 });
    expect(views.map((v) => v.id)).toEqual(["near", "far", "nogeo"]);
    expect(views[0].distanceKm).toBeGreaterThanOrEqual(0);
    expect(views[2].distanceKm).toBeNull();
  });
});
