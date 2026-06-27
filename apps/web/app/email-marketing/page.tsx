"use client";

// Email marketing — broadcast an email to a lead-source segment.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface Segment {
  id: string;
  name: string;
  matchCount: number;
}

export default function EmailMarketingPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [segments, setSegments] = useState<Segment[]>([]);
  const [segmentId, setSegmentId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    api
      .get<Segment[]>("/api/v1/segments")
      .then(setSegments)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load segments."));
  }, [user]);

  async function send() {
    if (!segmentId || !subject.trim() || !body.trim()) {
      setErr("Pick a segment and fill in the subject and body.");
      return;
    }
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      const res = await api.post<{ total: number; sent: number; failed: number }>(
        "/api/v1/email-marketing/broadcast",
        { segmentId, subject: subject.trim(), body },
      );
      setResult(`${res.total} recipients · ${res.sent} sent · ${res.failed} failed`);
      setBody("");
      setSubject("");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Broadcast failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Email Marketing</h1>
        <p className="text-sm text-slate-500">Send an email campaign to a lead-source segment.</p>
      </header>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}

      <div className="max-w-2xl space-y-4 rounded-lg border border-slate-200 bg-white p-5">
        <label className="block text-sm">
          <span className="mb-1 block text-slate-600">Segment</span>
          <select
            value={segmentId}
            onChange={(e) => setSegmentId(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select a segment…</option>
            {segments.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.matchCount})
              </option>
            ))}
          </select>
        </label>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject"
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write your email…"
          rows={8}
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={send}
            disabled={busy}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            Send campaign
          </button>
          {result && <span className="text-sm text-slate-600">{result}</span>}
        </div>
        <p className="text-xs text-slate-400">
          Only contacts with an email address who haven&apos;t opted out receive the campaign.
        </p>
      </div>
    </DashboardShell>
  );
}
