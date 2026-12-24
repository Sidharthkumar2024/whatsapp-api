"use client";

// Nexadly — Credit Engine (planning PDF §4). SUPER_ADMIN sets the credit cost
// of each AI/usage action; the app prices actions from active rules. Backed by
// module 13: /api/v1/admin/credit-rules (+ /actions, /cost-map).

import { FormEvent, useCallback, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";

interface Rule {
  id: string;
  action: string;
  label: string;
  description: string | null;
  cost: number;
  isActive: boolean;
}

interface KnownAction {
  action: string;
  label: string;
}

// The prices customers see on their wallet page.
const AI_PRICES = [
  { action: "ai.assistant", label: "Vani assistant question", hint: "One question by voice or text." },
  { action: "ai.chat_reply", label: "AI chat reply", hint: "One reply sent or suggested in a chat." },
  { action: "ai.writing", label: "AI writing", hint: "One broadcast, template or ad draft." },
  { action: "ai.other", label: "Any other AI action", hint: "Summaries, scoring, tone and the rest." },
] as const;

type PageAuth = ReturnType<typeof useAuth> & { user: NonNullable<ReturnType<typeof useAuth>["user"]> };
export default function CreditRulesPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <PortalLoading />;
  return <CreditRulesWorkspace key={platformActorUiKey(auth.user)} auth={{ ...auth, user: auth.user }} />;
}
function CreditRulesWorkspace({ auth }: { auth: PageAuth }) {
  const { user, features, signOut } = auth;
  const { isCurrent, invalidated } = useScopedUiSession();
  const [readReady, setReadReady] = useState(false);
  const canManage = canEditPlatformOperations(user.platformRole) && readReady && !invalidated;

  const [rules, setRules] = useState<Rule[]>([]);
  const [known, setKnown] = useState<KnownAction[]>([]);
  const [costInputs, setCostInputs] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [prices, setPrices] = useState<Record<string, string>>({});
  const [aiCredits, setAiCredits] = useState<boolean | null>(null);
  const [action, setAction] = useState("");
  const [label, setLabel] = useState("");
  const [cost, setCost] = useState("1");
  const [description, setDescription] = useState("");

  const refresh = useCallback(async () => {
    if (!isCurrent()) return; setReadReady(false);
    try {
      setErr(null);
      const [list, actions] = await Promise.all([
        api.get<Rule[]>("/api/v1/admin/credit-rules"),
        api.get<KnownAction[]>("/api/v1/admin/credit-rules/actions"),
      ]);
      if (!isCurrent()) return; setReadReady(true);
      setRules(list);
      setKnown(actions);
      setCostInputs(Object.fromEntries(list.map((r) => [r.id, String(r.cost)])));
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load credit rules (Super Admin only).");
    }
  }, [isCurrent]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    api.get<{ enabled: boolean }>("/api/v1/admin/credit-rules/ai-credits").then((data) => { if (isCurrent()) setAiCredits(data.enabled === true); }).catch(() => { /* the switch stays hidden */ });
  }, [isCurrent]);

  async function toggleAiCredits() {
    if (!canManage || !isCurrent() || aiCredits === null) return;
    const enabled = !aiCredits;
    if (enabled && !window.confirm("Start charging AI use to every customer's AI credits? Customers without credits will not be able to use AI.")) return;
    setErr(null);
    try {
      await api.put("/api/v1/admin/credit-rules/ai-credits", { enabled });
      if (!isCurrent()) return;
      setAiCredits(enabled);
      setNotice(enabled ? "AI credits are on. Customers can buy them in Wallet." : "AI credits are off. AI use is not charged.");
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to change AI credits.");
    }
  }

  function pickKnown(a: string) {
    setAction(a);
    const match = known.find((k) => k.action === a);
    if (match && !label.trim()) setLabel(match.label);
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage || !isCurrent()) return;
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/admin/credit-rules", {
        action: action.trim(),
        label: label.trim(),
        cost: Number(cost),
        description: description.trim() || undefined,
      });
      if (!isCurrent()) return;
      setAction("");
      setLabel("");
      setCost("1");
      setDescription("");
      setNotice("Credit rule created.");
      await refresh();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to create rule.");
    }
  }

  async function savePrice(target: (typeof AI_PRICES)[number]) {
    if (!canManage || !isCurrent()) return;
    const rule = rules.find((item) => item.action === target.action);
    const next = Number(prices[target.action] ?? rule?.cost ?? 1);
    if (!Number.isInteger(next) || next < 0) { setErr("Enter a whole number of credits."); return; }
    setErr(null);
    try {
      if (rule) await api.patch(`/api/v1/admin/credit-rules/${rule.id}`, { cost: next, isActive: true });
      else await api.post("/api/v1/admin/credit-rules", { action: target.action, label: target.label, cost: next });
      if (!isCurrent()) return;
      setNotice(`${target.label}: ${next === 0 ? "free" : `${next} credits`}. It applies within a minute.`);
      await refresh();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the price.");
    }
  }

  async function saveCost(id: string) {
    if (!canManage || !isCurrent()) return;
    try {
      await api.patch(`/api/v1/admin/credit-rules/${id}`, { cost: Number(costInputs[id] || 0) });
      if (!isCurrent()) return;
      setNotice("Cost updated.");
      await refresh();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to update cost.");
    }
  }

  async function toggleActive(r: Rule) {
    if (!canManage || !isCurrent()) return;
    try {
      await api.patch(`/api/v1/admin/credit-rules/${r.id}`, { isActive: !r.isActive });
      if (!isCurrent()) return;
      await refresh();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to toggle.");
    }
  }

  async function remove(id: string) {
    if (!canManage || !isCurrent()) return;
    if (!window.confirm("Delete this rule?")) return;
    try {
      await api.delete(`/api/v1/admin/credit-rules/${id}`);
      if (!isCurrent()) return;
      await refresh();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    }
  }


  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Super Admin</p>
        <h1 className="text-2xl font-semibold text-slate-950">AI credits & prices</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Decide whether AI use is charged and what each AI action costs. ₹1 buys 100 credits.
        </p>
      </div>

      {err && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>}
      {notice && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {!canEditPlatformOperations(user.platformRole) && <p role="status" className="mb-4 text-sm text-slate-500">Read-only: credit rule changes require Owner or Operations access.</p>}
      {aiCredits !== null && (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="max-w-2xl">
            <h2 className="text-base font-semibold text-slate-950">Charge AI use to customers</h2>
            <p className="mt-1 text-sm text-slate-500">{aiCredits ? "On. Vani and other AI tools use the customer's AI credits. Each plan's monthly credits are added first." : "Off. Customers use AI without paying for it here. Set your prices below before you turn this on."}</p>
          </div>
          <button type="button" role="switch" aria-checked={aiCredits} aria-label="Charge AI use to customers" disabled={!canManage} onClick={() => void toggleAiCredits()}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${aiCredits ? "bg-emerald-600" : "bg-slate-300"}`}>
            <span className={`absolute left-1 top-1 size-5 rounded-full bg-white shadow transition-transform ${aiCredits ? "translate-x-5" : ""}`} />
          </button>
        </section>
      )}
      <section aria-label="AI prices" className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {AI_PRICES.map((target) => {
          const rule = rules.find((item) => item.action === target.action && item.isActive);
          const value = prices[target.action] ?? String(rule?.cost ?? 1);
          return (
            <form key={target.action} onSubmit={(event) => { event.preventDefault(); void savePrice(target); }} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <label htmlFor={`price-${target.action}`} className="text-sm font-semibold text-slate-950">{target.label}</label>
              <p className="mt-1 text-xs text-slate-500">{target.hint}</p>
              <div className="mt-auto flex items-center gap-2 pt-3">
                <input id={`price-${target.action}`} type="number" min={0} max={1000000} step={1} disabled={!canManage} value={value}
                  onChange={(event) => setPrices((current) => ({ ...current, [target.action]: event.target.value }))}
                  className="min-h-10 w-full min-w-0 rounded-xl border border-slate-300 px-3 text-sm" />
                <button type="submit" disabled={!canManage} aria-label={`Save price for ${target.label}`} className="nx-workspace-button min-h-10 rounded-xl px-4">Save</button>
              </div>
              <p className="mt-2 text-xs text-slate-500">{Number(value) === 0 ? "Free for customers" : `= ₹${(Number(value) / 100).toFixed(2)} each`}</p>
            </form>
          );
        })}
      </section>
      <button type="button" onClick={() => void refresh()} className="mb-4 nx-workspace-button min-h-10 rounded-xl px-4">Refresh rules</button>
      <div className="grid gap-6 lg:grid-cols-[340px,1fr]">
        <form onSubmit={create} className="h-fit rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><fieldset disabled={!canManage} className="min-w-0">
          <h2 className="text-base font-semibold text-slate-950">New rule</h2>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Action
            <input value={action} onChange={(e) => pickKnown(e.target.value)} list="known-actions" required placeholder="ai.review_reply" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <datalist id="known-actions">
              {known.map((k) => <option key={k.action} value={k.action}>{k.label}</option>)}
            </datalist>
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Label
            <input value={label} onChange={(e) => setLabel(e.target.value)} required className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Cost (credits)
            <input type="number" min={0} value={cost} onChange={(e) => setCost(e.target.value)} required className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Description
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="mt-4 w-full nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">Create rule</button>
        </fieldset></form>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Action</th>
                <th className="px-4 py-2">Cost</th>
                <th className="px-4 py-2">Active</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rules.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-4 text-slate-500">No rules yet.</td></tr>
              )}
              {rules.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium text-slate-800">{r.label}</div>
                    <div className="text-xs text-slate-400">{r.action}</div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-1">
                      <input
                        disabled={!canManage}
                        aria-label={`Cost for ${r.label}`}
                        type="number"
                        min={0}
                        value={costInputs[r.id] ?? ""}
                        onChange={(e) => setCostInputs((c) => ({ ...c, [r.id]: e.target.value }))}
                        className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm"
                      />
                      <button disabled={!canManage} onClick={() => void saveCost(r.id)} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">Save</button>
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <button disabled={!canManage} onClick={() => void toggleActive(r)} className={`rounded-full border px-2 py-0.5 text-xs font-medium ${r.isActive ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-500"}`}>
                      {r.isActive ? "active" : "inactive"}
                    </button>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button disabled={!canManage} onClick={() => void remove(r.id)} className="text-xs text-slate-400 hover:text-red-600">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardShell>
  );
}
