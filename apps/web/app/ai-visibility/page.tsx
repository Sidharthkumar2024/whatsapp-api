"use client";

// AI Search Visibility (Phase C differentiator). Track whether your
// business is named when a customer asks an AI assistant for the best
// <category> in <city>. Weekly automatic checks + on-demand refresh.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { NxPageHeader, NxCard, NxInput } from "../../src/components/ui/Nexa";
import { Sparkles, Check, X } from "lucide-react";

interface LatestCheck {
  mentioned: boolean;
  position: number | null;
  competitors: string[];
  checkedAt: string;
}
interface Query {
  id: string;
  query: string;
  businessName: string;
  isActive: boolean;
  latest: LatestCheck | null;
}
interface Summary {
  queries: number;
  checkedQueries: number;
  mentionedQueries: number;
  visibilityScore: number | null;
  avgPosition: number | null;
}
interface Response {
  summary: Summary;
  queries: Query[];
}

export default function AiVisibilityPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [data, setData] = useState<Response | null>(null);
  const [newQuery, setNewQuery] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      setData(await api.get<Response>("/api/v1/ai-visibility"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function addQuery(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (newQuery.trim().length < 5) return;
    setErr(null);
    try {
      await api.post("/api/v1/ai-visibility", { query: newQuery.trim() });
      setNewQuery("");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Could not add query.");
    }
  }

  async function runCheck(id: string) {
    setChecking(id);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/ai-visibility/${id}/check`);
      setNotice("Check complete.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Check failed (AI provider configured?).");
    } finally {
      setChecking(null);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Stop tracking this query?")) return;
    try {
      await api.delete(`/api/v1/ai-visibility/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed.");
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  const summary = data?.summary;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <NxPageHeader
        kicker="AI discovery"
        title="AI Search Visibility"
        subtitle="Are you named when customers ask AI assistants for the best in your category? Tracked weekly, so you catch AI-search share before competitors do."
      />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>
      )}

      {summary && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">AI visibility score</p>
            <p className={`mt-1 text-3xl font-bold ${
              summary.visibilityScore == null ? "text-slate-400"
                : summary.visibilityScore >= 60 ? "text-emerald-600"
                : summary.visibilityScore >= 30 ? "text-amber-600" : "text-red-600"
            }`}>
              {summary.visibilityScore == null ? "—" : `${summary.visibilityScore}%`}
            </p>
            <p className="text-xs text-slate-500">named in {summary.mentionedQueries}/{summary.checkedQueries} checked queries</p>
          </NxCard>
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Avg position</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{summary.avgPosition ?? "—"}</p>
            <p className="text-xs text-slate-500">when named in AI answers</p>
          </NxCard>
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Tracked queries</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{summary.queries}</p>
            <p className="text-xs text-slate-500">checked automatically each week</p>
          </NxCard>
        </div>
      )}

      <NxCard className="mb-6">
        <form onSubmit={addQuery} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[16rem]">
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Add a query customers might ask an AI
            </label>
            <NxInput
              value={newQuery}
              onChange={(e) => setNewQuery(e.target.value)}
              placeholder="e.g. best hair salon in Indiranagar"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-br from-primary-500 to-primary-700 px-4 text-sm font-semibold text-white hover:from-primary-600 hover:to-primary-800"
          >
            <Sparkles className="h-4 w-4" />
            Track
          </button>
        </form>
      </NxCard>

      <div className="space-y-3">
        {data?.queries.length === 0 && (
          <p className="text-sm text-slate-500">No queries tracked yet. Add one above.</p>
        )}
        {data?.queries.map((q) => (
          <NxCard key={q.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">“{q.query}”</p>
                {q.latest ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                    {q.latest.mentioned ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                        <Check className="h-3 w-3" /> Named{q.latest.position ? ` at #${q.latest.position}` : ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                        <X className="h-3 w-3" /> Not named
                      </span>
                    )}
                    {q.latest.competitors.length > 0 && (
                      <span className="text-slate-500">
                        AI named: {q.latest.competitors.slice(0, 3).join(", ")}
                        {q.latest.competitors.length > 3 ? "…" : ""}
                      </span>
                    )}
                    <span className="text-slate-400">
                      · {new Date(q.latest.checkedAt).toLocaleDateString()}
                    </span>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-400">Not checked yet — run a check or wait for the weekly sweep.</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void runCheck(q.id)}
                  disabled={checking === q.id}
                  className="rounded-lg border border-primary-200 bg-primary-50 px-3 py-1.5 text-xs font-semibold text-primary-700 hover:bg-primary-100 disabled:opacity-50"
                >
                  {checking === q.id ? "Checking…" : "Check now"}
                </button>
                <button
                  onClick={() => void remove(q.id)}
                  className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-500 hover:text-red-600"
                >
                  Remove
                </button>
              </div>
            </div>
          </NxCard>
        ))}
      </div>
    </DashboardShell>
  );
}
