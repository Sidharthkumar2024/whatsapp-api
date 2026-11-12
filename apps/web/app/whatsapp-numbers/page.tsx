"use client";

// WhatsApp numbers: one card per number with its quality, limit and status.
// Numbers that need attention come first. Adding a number stays on
// WhatsApp setup.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { QUALITY, limitLabel, qualityRank as rank } from "../../src/components/numbers/labels";

interface NumberCard {
  id: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean; status: string;
  qualityRating: string | null; messagingLimitTier: string | null;
}

export default function WhatsAppNumbersPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [numbers, setNumbers] = useState<NumberCard[] | null>(null);
  const [sort, setSort] = useState<"attention" | "name">("attention");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api.get<NumberCard[]>("/api/v1/whatsapp/numbers").then(setNumbers).catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load numbers."));
  }, [user]);

  const sorted = useMemo(() => [...(numbers ?? [])].sort((a, b) =>
    sort === "name"
      ? (a.label ?? a.displayPhoneNumber ?? "").localeCompare(b.label ?? b.displayPhoneNumber ?? "")
      : (a.status === "ACTIVE" ? 0 : 1) - (b.status === "ACTIVE" ? 0 : 1) || rank(a.qualityRating) - rank(b.qualityRating) || Number(b.isPrimary) - Number(a.isPrimary)), [numbers, sort]);

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">WhatsApp numbers</h1>
          <p className="text-sm text-slate-500">Each number's quality, daily limit and settings. Open a number to manage it.</p>
        </div>
        <div className="flex gap-2">
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value === "name" ? "name" : "attention")} className="rounded-md border border-slate-300 px-2 py-2 text-sm">
            <option value="attention">Needs attention first</option><option value="name">By name</option>
          </select>
          <Link href="/whatsapp-settings" className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white">Add number</Link>
        </div>
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!numbers ? <p className="text-sm text-slate-500">Loading…</p> : sorted.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          No number connected yet. <Link href="/whatsapp-settings" className="font-semibold underline">Connect one</Link>
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((n) => {
            const q = n.qualityRating ? QUALITY[n.qualityRating.toUpperCase()] : null;
            return (
              <li key={n.id}>
                <Link href={`/whatsapp-numbers/${n.id}`} className="block rounded-lg border border-slate-200 bg-white p-4 hover:border-slate-400">
                  <p className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-slate-900">{n.label || n.displayPhoneNumber || "WhatsApp number"}</span>
                    {n.isPrimary && <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-600">Primary</span>}
                  </p>
                  <p className="text-sm text-slate-600">{n.displayPhoneNumber ?? "Phone number not saved"}</p>
                  <p className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                    {n.status !== "ACTIVE"
                      ? <span className="rounded-full bg-slate-200 px-2 py-0.5 text-slate-700">Disconnected</span>
                      : <span className={`rounded-full px-2 py-0.5 ${q?.tone ?? "bg-slate-100 text-slate-600"}`}>{q?.label ?? "Quality not checked yet"}</span>}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">{limitLabel(n.messagingLimitTier)}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}
