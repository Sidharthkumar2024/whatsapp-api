import { prisma, GmbLocationStatus } from "@nexaflow/db";

// =====================================================================
// Store locator (T-037, Synup-style). A PUBLIC directory of a tenant's
// live business locations, optionally sorted by distance from a visitor's
// coordinates. Read-only projection — never leaks internal fields
// (secretId, tenantId, sync timestamps, credentials). Only CONNECTED
// locations are shown.
// =====================================================================

/** Great-circle distance in kilometres between two lat/lng points. */
export function haversineKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const R = 6371; // Earth radius km
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

interface LocationRow {
  id: string;
  name: string;
  storeCode: string | null;
  phone: string | null;
  website: string | null;
  primaryCategory: string | null;
  addressLine: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  reviewCount: number;
  placeId: string | null;
}

export interface PublicStoreView {
  id: string;
  name: string;
  storeCode: string | null;
  phone: string | null;
  website: string | null;
  category: string | null;
  address: {
    line: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    country: string | null;
  };
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  reviewCount: number;
  /** Deep link to the location on Google Maps when a placeId is known. */
  mapsUrl: string | null;
  /** Distance in km from the query point, when one was supplied. */
  distanceKm: number | null;
}

function toPublicView(row: LocationRow, distanceKm: number | null): PublicStoreView {
  return {
    id: row.id,
    name: row.name,
    storeCode: row.storeCode,
    phone: row.phone,
    website: row.website,
    category: row.primaryCategory,
    address: {
      line: row.addressLine,
      city: row.city,
      region: row.region,
      postalCode: row.postalCode,
      country: row.country,
    },
    latitude: row.latitude,
    longitude: row.longitude,
    rating: row.rating,
    reviewCount: row.reviewCount,
    mapsUrl: row.placeId
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          row.name,
        )}&query_place_id=${encodeURIComponent(row.placeId)}`
      : null,
    distanceKm: distanceKm === null ? null : Math.round(distanceKm * 10) / 10,
  };
}

export interface StoreLocatorQuery {
  /** Visitor latitude, for distance sort. */
  lat?: number;
  /** Visitor longitude, for distance sort. */
  lng?: number;
  /** Free-text filter over name / city / postal code / store code. */
  search?: string;
  /** Max results (default 50, cap 200). */
  limit?: number;
}

/**
 * Public store list for a tenant. When lat+lng are supplied, results are
 * sorted nearest-first with a computed distance; otherwise alphabetical by
 * name. Only CONNECTED locations are exposed.
 */
export async function getPublicStores(
  tenantId: string,
  query: StoreLocatorQuery = {},
): Promise<PublicStoreView[]> {
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  const search = query.search?.trim();

  const rows = await prisma.gmbLocation.findMany({
    where: {
      tenantId,
      status: GmbLocationStatus.CONNECTED,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { city: { contains: search, mode: "insensitive" } },
              { postalCode: { contains: search, mode: "insensitive" } },
              { storeCode: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      storeCode: true,
      phone: true,
      website: true,
      primaryCategory: true,
      addressLine: true,
      city: true,
      region: true,
      postalCode: true,
      country: true,
      latitude: true,
      longitude: true,
      rating: true,
      reviewCount: true,
      placeId: true,
    },
    // Fetch a wider set when we're going to distance-sort so the nearest
    // ones aren't excluded by an alphabetical DB-side cut.
    take: query.lat !== undefined && query.lng !== undefined ? 200 : limit,
  });

  const hasPoint = query.lat !== undefined && query.lng !== undefined;
  const views = rows.map((row) => {
    const distanceKm =
      hasPoint && row.latitude !== null && row.longitude !== null
        ? haversineKm(query.lat!, query.lng!, row.latitude, row.longitude)
        : null;
    return toPublicView(row, distanceKm);
  });

  if (hasPoint) {
    // Nearest first; locations without coordinates sink to the bottom.
    views.sort((a, b) => {
      if (a.distanceKm === null && b.distanceKm === null) return 0;
      if (a.distanceKm === null) return 1;
      if (b.distanceKm === null) return -1;
      return a.distanceKm - b.distanceKm;
    });
  }

  return views.slice(0, limit);
}
