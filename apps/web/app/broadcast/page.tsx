"use client";

// Broadcast Report — list of WhatsApp broadcasts (Campaigns of type BROADCAST)
// with delivery stats. Entry point for the Broadcast section; "Create
// Broadcast" links to the wizard at /broadcast/create.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface Campaign {
  id: string;
  name: string;
  type: string;
  status: string;
  totalContacts: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  scheduledFor: string | null;
  createdAt: string;
  template?: { id: string; name: string } | null;
}

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "bg-slate-200 text-slate-700",
  SCHEDULED: "bg-blue-100 text-blue-700",
  RUNNING: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-emerald-100 text-emerald-700",
  FAILED: "bg-red-100 text-red-700",
  PAUSED: "bg-slate-200 text-slate-600",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

export default function BroadcastReportPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      setBusy(true);
      try {
        const rows = await api.get<Campaign[]>("/api/v1/campaigns");
        setCampaigns(rows);
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Failed to load broadcasts.");
      } finally {
        setBusy(false);
      }
    })();
  }, [user]);

  const broadcasts = useMemo(
    () => campaigns.filter((c) => c.type === "BROADCAST"),
    [campaigns],
  );

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav className="mb-1 text-xs text-slate-400">
            WhatsApp / <span className="text-slate-600">Broadcast Report</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight">WhatsApp Broadcast</h1>
          <p className="mt-1 text-sm text-slate-600">
            Every broadcast you&apos;ve sent or scheduled, with delivery stats.
          </p>
        </div>
        <Link
          href="/broadcast/create"
          className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow hover:bg-emerald-700"
        >
          + Create Broadcast
        </Link>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>
      )}

      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="px-3 py-2 font-medium">Broadcast</th>
              <th className="px-3 py-2 font-medium">Template</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Recipients</th>
              <th className="px-3 py-2 text-right font-medium">Sent</th>
              <th className="px-3 py-2 text-right font-medium">Delivered</th>
              <th className="px-3 py-2 text-right font-medium">Read</th>
              <th className="px-3 py-2 font-medium">When</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {busy && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-xs text-slate-400">
                  Loading broadcasts…
                </td>
              </tr>
            )}
            {!busy && broadcasts.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-10 text-center text-xs text-slate-400">
                  No broadcasts yet.{" "}
                  <Link href="/broadcast/create" className="font-medium text-emerald-700 underline">
                    Create your first broadcast
                  </Link>
                  .
                </td>
              </tr>
            )}
            {!busy &&
              broadcasts.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-medium text-slate-800">{c.name}</td>
                  <td className="px-3 py-2 text-slate-600">{c.template?.name ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        STATUS_STYLES[c.status] ?? "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {c.totalContacts.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {c.sentCount.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {c.deliveredCount.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {c.readCount.toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-500">
                    {c.status === "SCHEDULED" && c.scheduledFor
                      ? `Scheduled ${fmtDate(c.scheduledFor)}`
                      : fmtDate(c.createdAt)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
