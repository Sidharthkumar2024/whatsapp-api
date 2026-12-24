"use client";

// NPS surveys (Phase C). Report of WhatsApp-delivered Net Promoter Score
// responses. Agents send the ask from the inbox; scores are captured
// automatically when the customer replies with a number.

import { phoneLabel } from "../../src/lib/contactIdentity";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { NxPageHeader, NxCard, NxTable } from "../../src/components/ui/Nexa";

interface Summary {
  responses: number;
  promoters: number;
  passives: number;
  detractors: number;
  nps: number | null;
}
interface NpsRow {
  id: string;
  score: number;
  category: string;
  comment: string | null;
  createdAt: string;
  contact: { name: string; phoneNumber: string } | null;
}
interface Response {
  summary: Summary;
  recent: NpsRow[];
}

const CATEGORY_STYLE: Record<string, string> = {
  PROMOTER: "bg-emerald-50 text-emerald-700",
  PASSIVE: "bg-amber-50 text-amber-700",
  DETRACTOR: "bg-red-50 text-red-700",
};

export default function NpsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [data, setData] = useState<Response | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api
      .get<Response>("/api/v1/nps")
      .then(setData)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load."));
  }, [user]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  const s = data?.summary;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <NxPageHeader
        kicker="Customer experience"
        title="NPS surveys"
        subtitle="Net Promoter Score over WhatsApp. Send the ask from any conversation — scores are captured automatically when customers reply."
      />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {s && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">NPS</p>
            <p className={`mt-1 text-3xl font-bold ${
              s.nps == null ? "text-slate-400"
                : s.nps >= 50 ? "text-emerald-600"
                : s.nps >= 0 ? "text-amber-600" : "text-red-600"
            }`}>
              {s.nps == null ? "—" : s.nps}
            </p>
            <p className="text-xs text-slate-500">{s.responses} responses (90d)</p>
          </NxCard>
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Promoters</p>
            <p className="mt-1 text-3xl font-bold text-emerald-600">{s.promoters}</p>
            <p className="text-xs text-slate-500">scored 9–10</p>
          </NxCard>
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Passives</p>
            <p className="mt-1 text-3xl font-bold text-amber-600">{s.passives}</p>
            <p className="text-xs text-slate-500">scored 7–8</p>
          </NxCard>
          <NxCard>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Detractors</p>
            <p className="mt-1 text-3xl font-bold text-red-600">{s.detractors}</p>
            <p className="text-xs text-slate-500">scored 0–6</p>
          </NxCard>
        </div>
      )}

      <NxTable
        headers={["Customer", { label: "Score", align: "center" }, "Sentiment", "When"]}
        isEmpty={(data?.recent.length ?? 0) === 0}
        empty="No NPS responses yet. Send an NPS ask from a conversation to get started."
      >
        {data?.recent.map((r) => (
          <tr key={r.id}>
            <td className="px-4 py-3 font-medium">
              {r.contact?.name ?? "Unknown"}
              <span className="ml-2 text-xs text-slate-400">{phoneLabel(r.contact?.phoneNumber)}</span>
            </td>
            <td className="px-4 py-3 text-center text-lg font-bold text-slate-900">{r.score}</td>
            <td className="px-4 py-3">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${CATEGORY_STYLE[r.category] ?? "bg-slate-100 text-slate-600"}`}>
                {r.category.charAt(0) + r.category.slice(1).toLowerCase()}
              </span>
            </td>
            <td className="px-4 py-3 text-xs text-slate-500">
              {new Date(r.createdAt).toLocaleDateString()}
            </td>
          </tr>
        ))}
      </NxTable>
    </DashboardShell>
  );
}
