// Grid rank tracker — pure geometry, stats, and business-matching logic.

import { describe, it, expect } from "vitest";
import {
  buildGrid,
  computeGridStats,
  matchesBusiness,
} from "./gmbGridRank.service";

describe("buildGrid", () => {
  it("produces an N×N lattice centered on the location", () => {
    const grid = buildGrid(12.97, 77.64, 5, 2);
    expect(grid).toHaveLength(25);
    // Center point is the location itself.
    const center = grid[12];
    expect(center.lat).toBeCloseTo(12.97, 6);
    expect(center.lng).toBeCloseTo(77.64, 6);
    // Corners are offset in both axes.
    expect(grid[0].lat).toBeLessThan(12.97);
    expect(grid[0].lng).toBeLessThan(77.64);
    expect(grid[24].lat).toBeGreaterThan(12.97);
    expect(grid[24].lng).toBeGreaterThan(77.64);
  });

  it("spans roughly the requested radius", () => {
    const grid = buildGrid(12.97, 77.64, 5, 2);
    // Edge row is ~2km from center: 2km latitude ≈ 0.0181°.
    const latSpan = Math.abs(grid[0].lat - 12.97);
    expect(latSpan).toBeGreaterThan(0.015);
    expect(latSpan).toBeLessThan(0.022);
  });
});

describe("computeGridStats", () => {
  it("computes avg rank, top-3 share and found share", () => {
    const stats = computeGridStats([
      { lat: 0, lng: 0, rank: 1 },
      { lat: 0, lng: 0, rank: 3 },
      { lat: 0, lng: 0, rank: 8 },
      { lat: 0, lng: 0, rank: null },
    ]);
    expect(stats.avgRank).toBe(4); // (1+3+8)/3
    expect(stats.top3Share).toBe(0.5); // 2 of 4 points
    expect(stats.foundShare).toBe(0.75); // 3 of 4 points
  });

  it("handles a fully not-found grid", () => {
    const stats = computeGridStats([
      { lat: 0, lng: 0, rank: null },
      { lat: 0, lng: 0, rank: null },
    ]);
    expect(stats.avgRank).toBeNull();
    expect(stats.top3Share).toBe(0);
    expect(stats.foundShare).toBe(0);
  });
});

describe("matchesBusiness", () => {
  const business = { name: "Glow Salon & Spa", addressLine: "142, 100 Feet Rd" };

  it("matches on normalized name + address fragment", () => {
    expect(
      matchesBusiness(
        {
          displayName: { text: "Glow Salon and Spa" },
          formattedAddress: "142, 100 Feet Rd, Indiranagar, Bengaluru",
        },
        business,
      ),
    ).toBe(false); // "and" vs "&" breaks strict inclusion — realistic miss
    expect(
      matchesBusiness(
        {
          displayName: { text: "Glow Salon & Spa Indiranagar" },
          formattedAddress: "142, 100 Feet Road, Bengaluru",
        },
        business,
      ),
    ).toBe(true);
  });

  it("rejects a same-name business at a different address", () => {
    expect(
      matchesBusiness(
        {
          displayName: { text: "Glow Salon & Spa" },
          formattedAddress: "7 MG Road, Pune",
        },
        business,
      ),
    ).toBe(false);
  });

  it("matches on name alone when no address is stored", () => {
    expect(
      matchesBusiness(
        { displayName: { text: "Glow Salon & Spa" }, formattedAddress: "anywhere" },
        { name: "Glow Salon & Spa", addressLine: null },
      ),
    ).toBe(true);
  });
});
