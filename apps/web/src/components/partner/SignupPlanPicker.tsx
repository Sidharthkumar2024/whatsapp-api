"use client";

// Partner plan → which plan people who sign up on your domain start their
// free trial on.

import { useEffect, useState } from "react";
import { api, ApiClientError } from "../../lib/api";

interface Data { chosenPlanId: string | null; effectivePlanId: string | null; plans: Array<{ id: string; displayName: string; partnerLevel: string | null }> }

export function SignupPlanPicker({ trialDays }: { trialDays: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setMsg(null);
    try {
      setData(await api.get<Data>("/api/v1/partner/program/signup-plan"));
    } catch {
      setMsg({ ok: false, text: "Unable to load the trial plan." });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);
  const effective = data?.plans.find((p) => p.id === data.effectivePlanId);

  async function choose(planId: string) {
    if (saving) return;
    setSaving(true);
    setMsg(null);
    try {
      const { chosenPlanId } = await api.put<Pick<Data, "chosenPlanId">>("/api/v1/partner/program/signup-plan", { planId: planId || null });
      setData((current) => current && { ...current, chosenPlanId, effectivePlanId: chosenPlanId });
      setMsg({ ok: true, text: "Saved." });
      if (chosenPlanId === null) {
        try {
          setData(await api.get<Data>("/api/v1/partner/program/signup-plan"));
        } catch {
          // The write succeeded. The default label can wait until the next load.
        }
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiClientError ? e.message : "Unable to save." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="signup-plan-heading" className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 id="signup-plan-heading" className="text-base font-semibold text-slate-900">Sign-ups on your domain</h2>
      <p className="text-sm text-slate-600">
        People who sign up on your custom domain become your customers, on a {trialDays}-day free trial. Activate them from Customers to keep them.
      </p>
      {loading && <p role="status" className="mt-3 text-sm text-slate-600">Loading trial plan…</p>}
      {data && (
        <label className="mt-3 block text-sm font-medium text-slate-700">Trial plan
          <select value={data.chosenPlanId ?? ""} disabled={saving} onChange={(e) => void choose(e.target.value)} className="nx-input mt-1 block min-h-10 w-full max-w-sm disabled:opacity-60">
            <option value="">Automatic{effective && !data.chosenPlanId ? ` (${effective.displayName})` : ""}</option>
            {data.plans.map((p) => <option key={p.id} value={p.id}>{p.displayName}{p.partnerLevel === "BASIC" ? " · Basic" : ""}</option>)}
          </select>
        </label>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-xs font-medium ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
      {!data && !loading && <button type="button" onClick={() => void load()} className="mt-2 text-sm font-semibold text-emerald-700 underline">Retry loading trial plan</button>}
    </section>
  );
}
