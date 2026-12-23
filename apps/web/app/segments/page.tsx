"use client";

// Contact Segments — saved audiences grouped by where the lead came from.
// Pick one or more lead sources; the segment shows a live match count.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface Segment {
  id: string;
  name: string;
  description: string | null;
  sources: string[];
  matchCount: number;
}

interface SourceAttribution {
  source: string;
  leads: number;
  won: number;
  lost: number;
  open: number;
  conversionRate: number;
}

const SOURCE_LABELS: Record<string, string> = {
  WEBSITE: "Website",
  META_ADS: "Meta Ads",
  INSTAGRAM_ADS: "Instagram Ads",
  WEBSITE_FORM: "Website Form",
  LEAD_PORTAL: "Lead source",
  WEBSITE_CHATBOT: "Website Chatbot",
  AI_CALLING: "AI Calling",
  EMAIL_MARKETING: "Email Marketing",
  SMS_MARKETING: "SMS Marketing",
  WHATSAPP: "WhatsApp",
  MANUAL: "Manual",
  IMPORT: "Import",
  API: "API",
};
const sourceLabel = (s: string) => (s === "UNKNOWN" ? "Unknown" : SOURCE_LABELS[s] ?? s);
const ALL_SOURCES = Object.keys(SOURCE_LABELS);

export default function SegmentsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [segments, setSegments] = useState<Segment[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sources, setSources] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [breakdown, setBreakdown] = useState<{ source: string; count: number }[]>([]);
  const [attribution, setAttribution] = useState<SourceAttribution[]>([]);

  async function refresh() {
    try {
      setErr(null);
      const [segs, bd, attr] = await Promise.all([
        api.get<Segment[]>("/api/v1/segments"),
        api.get<{ source: string; count: number }[]>("/api/v1/segments/sources/breakdown"),
        api.get<SourceAttribution[]>("/api/v1/segments/sources/attribution"),
      ]);
      setSegments(segs);
      setBreakdown(bd);
      setAttribution(attr);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load segments.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function toggleSource(s: string) {
    setSources((prev) => {
      const next = new Set(prev);
      next.has(s) ? next.delete(s) : next.add(s);
      return next;
    });
  }

  function resetForm() {
    setName("");
    setDescription("");
    setSources(new Set());
    setCreating(false);
  }

  async function save() {
    if (!name.trim()) {
      setErr("Give the segment a name.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/segments", {
        name: name.trim(),
        description: description.trim() || undefined,
        sources: [...sources],
      });
      resetForm();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create the segment.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this segment?")) return;
    try {
      await api.delete(`/api/v1/segments/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the segment.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Segments</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Group contacts by where the lead came from — website, ads, chatbot, AI calling, email or
            SMS — and target campaigns and automations at each source.
          </p>
        </div>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            New segment
          </button>
        )}
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {breakdown.length > 0 && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">
            Contacts by lead source
          </p>
          <div className="flex flex-wrap gap-2">
            {breakdown.map((b) => (
              <span
                key={b.source}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700"
              >
                {sourceLabel(b.source)}
                <span className="font-semibold text-slate-900">{b.count}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {attribution.length > 0 && (
        <div className="mb-6 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <p className="border-b border-slate-100 px-4 py-3 text-xs font-medium uppercase tracking-wide text-slate-400">
            Conversion by lead source
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="px-4 py-2 text-right font-medium">Leads</th>
                <th className="px-4 py-2 text-right font-medium">Won</th>
                <th className="px-4 py-2 text-right font-medium">Lost</th>
                <th className="px-4 py-2 text-right font-medium">Open</th>
                <th className="px-4 py-2 text-right font-medium">Conv.</th>
              </tr>
            </thead>
            <tbody>
              {attribution.map((a) => (
                <tr key={a.source} className="border-t border-slate-100">
                  <td className="px-4 py-2 text-slate-700">{sourceLabel(a.source)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-slate-900">{a.leads}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-medium text-emerald-700">{a.won}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-slate-500">{a.lost}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-slate-500">{a.open}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-medium text-slate-900">
                    {(a.conversionRate * 100).toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">New segment</h2>
          <div className="space-y-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Segment name (e.g. Meta Ads leads)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">
                Lead sources {sources.size === 0 && "(none = all contacts)"}
              </p>
              <div className="flex flex-wrap gap-2">
                {ALL_SOURCES.map((s) => (
                  <button
                    key={s}
                    onClick={() => toggleSource(s)}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      sources.has(s)
                        ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {SOURCE_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={save}
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              Create segment
            </button>
            <button onClick={resetForm} className="text-sm text-slate-500 hover:underline">
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {segments.map((seg) => (
          <div key={seg.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between">
              <h3 className="font-medium text-slate-900">{seg.name}</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {seg.matchCount} contacts
              </span>
            </div>
            {seg.description && <p className="mt-1 text-sm text-slate-500">{seg.description}</p>}
            <div className="mt-3 flex flex-wrap gap-1">
              {seg.sources.length === 0 ? (
                <span className="text-xs text-slate-400">All sources</span>
              ) : (
                seg.sources.map((s) => (
                  <span key={s} className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                    {SOURCE_LABELS[s] ?? s}
                  </span>
                ))
              )}
            </div>
            {user.role === "BUSINESS_ADMIN" && <div className="mt-3 border-t border-slate-100 pt-2 text-xs">
              <button onClick={() => remove(seg.id)} className="text-red-600 hover:underline">
                Delete
              </button>
            </div>}
          </div>
        ))}
        {segments.length === 0 && !creating && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No segments yet. Create one to target contacts by lead source.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
