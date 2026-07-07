"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { API_BASE } from "../../../src/lib/api";

// Public store locator (T-037). Unauthenticated end-customer page: search a
// tenant's live locations and sort them nearest-first via the browser's
// geolocation. Consumes GET /api/v1/public/store-locator/:tenantId.

interface StoreView {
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
  mapsUrl: string | null;
  distanceKm: number | null;
}

function formatAddress(a: StoreView["address"]): string {
  return [a.line, a.city, a.region, a.postalCode, a.country]
    .filter(Boolean)
    .join(", ");
}

export default function StoreLocatorPage() {
  const params = useParams<{ tenantId: string }>();
  const tenantId = params?.tenantId;

  const [stores, setStores] = useState<StoreView[]>([]);
  const [search, setSearch] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (coords) {
        qs.set("lat", String(coords.lat));
        qs.set("lng", String(coords.lng));
      }
      const res = await fetch(
        `${API_BASE}/api/v1/public/store-locator/${tenantId}?${qs.toString()}`,
      );
      const json = (await res.json()) as { success: boolean; data?: StoreView[] };
      if (!res.ok || !json.success) throw new Error("Failed to load stores.");
      setStores(json.data ?? []);
    } catch {
      setError("We couldn't load locations right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, search, coords]);

  useEffect(() => {
    void load();
  }, [load]);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError("Location isn't available in this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      () => {
        setError("We couldn't get your location. Check your browser permissions.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl bg-slate-50 px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900">Find a location</h1>
        <p className="mt-1 text-sm text-slate-500">
          Search our stores or use your location to find the nearest one.
        </p>
      </header>

      <div className="mb-5 flex flex-col gap-2 sm:flex-row">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="City, postal code, or store name"
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={useMyLocation}
          disabled={locating}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {locating ? "Locating…" : coords ? "📍 Near me" : "Use my location"}
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-10 text-center text-sm text-slate-400">Loading…</p>
      ) : stores.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">
          No locations found{search ? " for your search" : ""}.
        </p>
      ) : (
        <ul className="space-y-3">
          {stores.map((s) => (
            <li
              key={s.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{s.name}</h2>
                  {s.category && (
                    <p className="text-xs text-slate-400">{s.category}</p>
                  )}
                </div>
                {s.distanceKm !== null && (
                  <span className="shrink-0 rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                    {s.distanceKm} km
                  </span>
                )}
              </div>

              {formatAddress(s.address) && (
                <p className="mt-2 text-sm text-slate-600">{formatAddress(s.address)}</p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                {s.rating !== null && (
                  <span className="text-amber-600">
                    ★ {s.rating.toFixed(1)}
                    <span className="text-slate-400"> ({s.reviewCount})</span>
                  </span>
                )}
                {s.phone && (
                  <a href={`tel:${s.phone}`} className="text-indigo-600 hover:underline">
                    {s.phone}
                  </a>
                )}
                {s.website && (
                  <a
                    href={s.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 hover:underline"
                  >
                    Website
                  </a>
                )}
                {s.mapsUrl && (
                  <a
                    href={s.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-indigo-600 hover:underline"
                  >
                    Directions →
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
