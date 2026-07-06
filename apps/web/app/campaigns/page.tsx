"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";
import { NxPageHeader } from "../../src/components/ui/Nexa";

interface Campaign {
  id: string;
  name: string;
  status: string;
  type: string;
  totalContacts: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  createdAt: string;
  template: { id: string; name: string };
}

// Phase 2a: engagement states a finished broadcast can be re-targeted on.
const RETARGET_STATES = [
  { key: "delivered", label: "Delivered" },
  { key: "read", label: "Read" },
  { key: "not_read", label: "Delivered but not read" },
  { key: "replied", label: "Replied" },
  { key: "not_replied", label: "Did not reply" },
  { key: "failed", label: "Failed" },
] as const;
type RetargetStateKey = (typeof RETARGET_STATES)[number]["key"];

interface RetargetPreview {
  matched: number;
  counts: Record<RetargetStateKey, number>;
  sourceRecipients: number;
}

export default function CampaignsPage() {
  const { t } = useI18n();
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Retarget dialog state (Phase 2a).
  const [retargetFor, setRetargetFor] = useState<Campaign | null>(null);
  const [retargetStates, setRetargetStates] = useState<RetargetStateKey[]>([
    "not_read",
  ]);
  const [retargetPreview, setRetargetPreview] = useState<RetargetPreview | null>(
    null,
  );
  const [retargetBusy, setRetargetBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    api
      .get<Campaign[]>("/api/v1/campaigns")
      .then(setCampaigns)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : t("campaigns.loadFailed")));
  }, [user]);

  // Live audience preview whenever the dialog is open and states change.
  useEffect(() => {
    if (!retargetFor || retargetStates.length === 0) {
      setRetargetPreview(null);
      return;
    }
    let cancelled = false;
    api
      .get<RetargetPreview>(
        `/api/v1/campaigns/${retargetFor.id}/retarget-audience?states=${retargetStates.join(",")}`,
      )
      .then((preview) => {
        if (!cancelled) setRetargetPreview(preview);
      })
      .catch(() => {
        if (!cancelled) setRetargetPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [retargetFor, retargetStates]);

  function toggleRetargetState(key: RetargetStateKey) {
    setRetargetStates((prev) =>
      prev.includes(key) ? prev.filter((s) => s !== key) : [...prev, key],
    );
  }

  async function createRetarget() {
    if (!retargetFor || retargetStates.length === 0) return;
    setRetargetBusy(true);
    setErr(null);
    try {
      const created = await api.post<Campaign>(
        `/api/v1/campaigns/${retargetFor.id}/retarget`,
        { states: retargetStates },
      );
      setNotice(
        `Re-broadcast "${created.name}" created as a draft with ${created.totalContacts} recipients. Review and send it from the list below.`,
      );
      setRetargetFor(null);
      const fresh = await api.get<Campaign[]>("/api/v1/campaigns");
      setCampaigns(fresh);
    } catch (e) {
      setErr(
        e instanceof ApiClientError ? e.message : "Retarget campaign failed.",
      );
    } finally {
      setRetargetBusy(false);
    }
  }

  async function send(id: string) {
    if (!confirm(t("campaigns.confirmSend"))) return;
    try {
      await api.post(`/api/v1/campaigns/${id}/send`);
      const fresh = await api.get<Campaign[]>("/api/v1/campaigns");
      setCampaigns(fresh);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("campaigns.sendFailed"));
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <NxPageHeader kicker="Marketing" title={t("campaigns.title")} subtitle={t("campaigns.subtitle")} />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-soft">
        <table className="w-full text-sm">
          <thead className="bg-slate-50/70 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-4 py-3">{t("campaigns.colName")}</th>
              <th className="px-4 py-3">{t("campaigns.colTemplate")}</th>
              <th className="px-4 py-3">{t("campaigns.colStatus")}</th>
              <th className="px-4 py-3 text-right">{t("campaigns.colSentTotal")}</th>
              <th className="px-4 py-3 text-right">{t("campaigns.colDelivered")}</th>
              <th className="px-4 py-3 text-right">{t("campaigns.colRead")}</th>
              <th className="px-4 py-3">{t("campaigns.colCreated")}</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {campaigns.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium">{c.name}</td>
                <td className="px-4 py-3 text-slate-600">{c.template.name}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    {c.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  {c.sentCount} / {c.totalContacts}
                </td>
                <td className="px-4 py-3 text-right">{c.deliveredCount}</td>
                <td className="px-4 py-3 text-right">{c.readCount}</td>
                <td className="px-4 py-3 text-slate-500">
                  {new Date(c.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-2">
                    {(c.status === "DRAFT" || c.status === "SCHEDULED") && (
                      <button
                        onClick={() => send(c.id)}
                        className="rounded-md border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50"
                      >
                        {t("campaigns.sendNow")}
                      </button>
                    )}
                    {(c.status === "COMPLETED" || c.status === "RUNNING") &&
                      c.sentCount > 0 && (
                        <button
                          onClick={() => {
                            setRetargetFor(c);
                            setRetargetStates(["not_read"]);
                            setNotice(null);
                          }}
                          className="rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
                        >
                          Retarget
                        </button>
                      )}
                  </div>
                </td>
              </tr>
            ))}
            {campaigns.length === 0 && !err && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                  {t("campaigns.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {retargetFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <h2 className="text-sm font-semibold">
              Retarget “{retargetFor.name}”
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Re-broadcast to recipients of this campaign based on how they
              engaged. A new draft campaign is created — you pick the template
              and send it from the list.
            </p>

            <div className="mt-4 space-y-2">
              {RETARGET_STATES.map((s) => (
                <label key={s.key} className="flex items-center justify-between gap-2 text-sm">
                  <span className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={retargetStates.includes(s.key)}
                      onChange={() => toggleRetargetState(s.key)}
                      className="h-4 w-4"
                    />
                    {s.label}
                  </span>
                  {retargetPreview && (
                    <span className="text-xs text-slate-400">
                      {retargetPreview.counts[s.key]}
                    </span>
                  )}
                </label>
              ))}
            </div>

            <div className="mt-4 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
              {retargetStates.length === 0
                ? "Pick at least one state."
                : retargetPreview
                  ? `${retargetPreview.matched} unique recipient${retargetPreview.matched === 1 ? "" : "s"} match (of ${retargetPreview.sourceRecipients} reached).`
                  : "Counting recipients…"}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setRetargetFor(null)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => void createRetarget()}
                disabled={
                  retargetBusy ||
                  retargetStates.length === 0 ||
                  (retargetPreview?.matched ?? 0) === 0
                }
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {retargetBusy ? "Creating…" : "Create re-broadcast"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
