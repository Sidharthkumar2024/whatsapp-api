"use client";

// Partner plan → which plan people who sign up on your domain start their
// free trial on.

import { useEffect, useState } from "react";
import { api, ApiClientError } from "../../lib/api";

interface Data { chosenPlanId: string | null; effectivePlanId: string | null; plans: Array<{ id: string; displayName: string; partnerLevel: string | null }> }

export function SignupPlanPicker({ trialDays }: { trialDays: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { api.get<Data>("/api/v1/partner/program/signup-plan").then(setData).catch(() => setData(null)); }, []);
  if (!data) return null;
  const effective = data.plans.find((p) => p.id === data.effectivePlanId);

  async function choose(planId: string) {
    setMsg(null);
    try {
      await api.put("/api/v1/partner/program/signup-plan", { planId: planId || null });
      setData(await api.get<Data>("/api/v1/partner/program/signup-plan"));
      setMsg({ ok: true, text: "Saved." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiClientError ? e.message : "Unable to save." });
    }
  }

  return (
    <section aria-labelledby="signup-plan-heading" className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 id="signup-plan-heading" className="text-base font-semibold text-slate-900">Sign-ups on your domain</h2>
      <p className="text-sm text-slate-600">
        People who sign up on your custom domain become your customers, on a {trialDays}-day free trial. Activate them from Customers to keep them.
      </p>
      <label className="mt-3 block text-sm font-medium text-slate-700">Trial plan
        <select value={data.chosenPlanId ?? ""} onChange={(e) => void choose(e.target.value)} className="mt-1 block w-full max-w-sm rounded-md border border-slate-300 px-2 py-1.5 text-sm">
          <option value="">Automatic{effective && !data.chosenPlanId ? ` (${effective.displayName})` : ""}</option>
          {data.plans.map((p) => <option key={p.id} value={p.id}>{p.displayName}{p.partnerLevel === "BASIC" ? " · Basic" : ""}</option>)}
        </select>
      </label>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-xs font-medium ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}
