"use client";

// Drip Campaign step builder (modeled on the reference's visual canvas):
// a vertical chain of "Template Message" nodes — each picks a template and a
// delay — with a Configure side panel and Save. Persists to the sequence's
// steps[] via PATCH /api/v1/drip-sequences/:id.
//
// Backend stores delay as integer HOURS, so units here are Hours / Days
// (both map cleanly). Finer (minutes/seconds) delays need a backend
// delaySeconds field — a separate slice.

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../../src/lib/api";

type DelayUnit = "Hours" | "Days";

interface StepDraft {
  key: number;
  messageName: string;
  templateId: string;
  delayValue: number;
  delayUnit: DelayUnit;
}

interface TemplateLite {
  id: string;
  name: string;
  language: string;
  status: string;
}

interface SequenceDetail {
  id: string;
  name: string;
  steps: Array<{ delayHours: number; templateId: string; languageCode?: string }>;
}

function fromHours(h: number): { value: number; unit: DelayUnit } {
  if (h > 0 && h % 24 === 0) return { value: h / 24, unit: "Days" };
  return { value: h, unit: "Hours" };
}
function toHours(value: number, unit: DelayUnit): number {
  const v = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  return unit === "Days" ? v * 24 : v;
}

export default function DripBuilderPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [name, setName] = useState("");
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [selectedKey, setSelectedKey] = useState<number | null>(null);
  const [nextKey, setNextKey] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !id) return;
    void (async () => {
      try {
        const [seq, tmpls] = await Promise.all([
          api.get<SequenceDetail>(`/api/v1/drip-sequences/${id}`),
          api.get<TemplateLite[]>("/api/v1/templates"),
        ]);
        setName(seq.name);
        setTemplates(tmpls);
        let k = 1;
        const loaded: StepDraft[] = (seq.steps ?? []).map((s) => {
          const { value, unit } = fromHours(s.delayHours);
          return { key: k++, messageName: "", templateId: s.templateId, delayValue: value, delayUnit: unit };
        });
        if (loaded.length === 0) {
          loaded.push({ key: k++, messageName: "", templateId: "", delayValue: 0, delayUnit: "Hours" });
        }
        setSteps(loaded);
        setNextKey(k);
        setSelectedKey(loaded[0]?.key ?? null);
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Failed to load campaign.");
      }
    })();
  }, [user, id]);

  const selected = useMemo(() => steps.find((s) => s.key === selectedKey) ?? null, [steps, selectedKey]);

  function addStep() {
    const k = nextKey;
    setNextKey(k + 1);
    setSteps((cur) => [...cur, { key: k, messageName: "", templateId: "", delayValue: 0, delayUnit: "Hours" }]);
    setSelectedKey(k);
  }
  function updateStep(key: number, patch: Partial<StepDraft>) {
    setSteps((cur) => cur.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }
  function removeStep(key: number) {
    setSteps((cur) => (cur.length <= 1 ? cur : cur.filter((s) => s.key !== key)));
    if (selectedKey === key) setSelectedKey(null);
  }

  async function save() {
    setErr(null);
    setNotice(null);
    if (steps.some((s) => !s.templateId)) {
      return setErr("Every message node needs a template selected.");
    }
    const payloadSteps = steps.map((s) => {
      const tmpl = templates.find((t) => t.id === s.templateId);
      return {
        delayHours: toHours(s.delayValue, s.delayUnit),
        templateId: s.templateId,
        languageCode: tmpl?.language ?? "en_US",
      };
    });
    setBusy(true);
    try {
      await api.patch(`/api/v1/drip-sequences/${id}`, { steps: payloadSteps });
      setNotice("Campaign saved.");
      router.push("/drip-sequences");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save campaign.");
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav className="mb-1 text-xs text-slate-400">
            WhatsApp <span className="px-1">•</span>
            <Link href="/drip-sequences" className="hover:text-slate-600">
              Drip Campaign
            </Link>{" "}
            <span className="px-1">•</span>
            <span className="text-slate-600">Create Campaign</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight">{name || "Create Campaign"}</h1>
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Saving…" : "☁ Save Campaign"}
        </button>
      </header>

      {(err || notice) && (
        <div
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            err ? "border border-red-200 bg-red-50 text-red-700" : "border border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {err ?? notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr,340px]">
        {/* Canvas: vertical node chain */}
        <section className="rounded-lg border border-slate-200 bg-[radial-gradient(circle,#e2e8f0_1px,transparent_1px)] [background-size:16px_16px] p-6">
          <div className="mx-auto flex max-w-sm flex-col items-center">
            {steps.map((s, i) => {
              const tmpl = templates.find((t) => t.id === s.templateId);
              const hours = toHours(s.delayValue, s.delayUnit);
              return (
                <div key={s.key} className="flex w-full flex-col items-center">
                  {i > 0 && <div className="h-6 w-px border-l border-dashed border-slate-300" />}
                  <div
                    className={`w-full rounded-xl border bg-white shadow-sm ${
                      selectedKey === s.key ? "border-blue-400 ring-1 ring-blue-300" : "border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between rounded-t-xl bg-blue-50 px-3 py-2">
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                        💬 Template Message
                      </span>
                      {steps.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeStep(s.key)}
                          className="rounded p-0.5 text-red-500 hover:bg-red-50"
                          title="Remove"
                        >
                          🗑
                        </button>
                      )}
                    </div>
                    <div className="space-y-2 px-3 py-3 text-xs">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          🅑 Template
                        </div>
                        <div className={tmpl ? "font-medium text-slate-800" : "text-slate-400"}>
                          {tmpl ? `${tmpl.name} (${tmpl.language})` : "No template selected"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">⏱ Delay</div>
                        <div className="text-slate-700">
                          {hours === 0 ? "Immediately" : `${s.delayValue} ${s.delayUnit.toLowerCase()}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedKey(s.key)}
                        className="w-full rounded-md bg-blue-50 py-1.5 text-center text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                      >
                        ✎ Click to configure
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="h-6 w-px border-l border-dashed border-slate-300" />
            <button
              type="button"
              onClick={addStep}
              className="grid h-10 w-10 place-items-center rounded-full bg-emerald-500 text-xl text-white shadow hover:bg-emerald-600"
              title="Add message"
            >
              +
            </button>
          </div>
        </section>

        {/* Configure panel */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-800">Configure Template</h2>
            {!selected ? (
              <p className="mt-3 text-xs text-slate-400">Select a message node to configure it.</p>
            ) : (
              <div className="mt-3 space-y-3">
                <label className="block text-xs font-medium text-slate-600">
                  Message Name
                  <input
                    value={selected.messageName}
                    onChange={(e) => updateStep(selected.key, { messageName: e.target.value })}
                    placeholder="Enter message name"
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
                  Select Template
                  <select
                    value={selected.templateId}
                    onChange={(e) => updateStep(selected.key, { templateId: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">Select template…</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.language}){t.status !== "APPROVED" ? ` · ${t.status}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <span className="text-xs font-medium text-slate-600">Delay After This Message</span>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      value={selected.delayValue}
                      onChange={(e) => updateStep(selected.key, { delayValue: Number(e.target.value) })}
                      className="rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                    />
                    <select
                      value={selected.delayUnit}
                      onChange={(e) => updateStep(selected.key, { delayUnit: e.target.value as DelayUnit })}
                      className="rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                    >
                      <option value="Hours">Hours</option>
                      <option value="Days">Days</option>
                    </select>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">Wait this long before sending this message.</p>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </DashboardShell>
  );
}
