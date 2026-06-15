"use client";

// Create Broadcast — 5-step wizard (modeled on the reference design):
//   1. Broadcast Name
//   2. Recipients (upload / paste numbers)
//   3. Message Template (pick an approved template)
//   4. Advanced config (allow duplicates, labels)
//   5. Send / Schedule
//
// A broadcast is a Campaign of type BROADCAST: this posts the cleaned audience
// (raw numbers) to POST /api/v1/campaigns, then optionally /:id/send.

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface TemplateButtonLite {
  type: string;
  text: string;
}
interface TemplateLite {
  id: string;
  name: string;
  category: string;
  language: string;
  status: string;
  headerType?: string | null;
  headerText?: string | null;
  headerMediaUrl?: string | null;
  bodyText: string;
  footerText?: string | null;
  buttons?: TemplateButtonLite[] | null;
}

const BTN_ICON: Record<string, string> = {
  URL: "🔗 ",
  PHONE_NUMBER: "📞 ",
  COPY_CODE: "📋 ",
  FLOW: "➡️ ",
  CATALOG: "🛍️ ",
  MPM: "🛍️ ",
  ORDER_DETAILS: "🧾 ",
  OTP: "🔑 ",
};

const STEPS = [
  { key: "name", label: "Broadcast Name" },
  { key: "recipients", label: "Recipients Numbers" },
  { key: "template", label: "Message Template" },
  { key: "advanced", label: "Advanced Settings" },
  { key: "send", label: "Send / Schedule Broadcast" },
] as const;

/** Parse a CSV/pasted blob into normalized recipient numbers (client preview). */
function parseNumbers(blob: string, allowDuplicates: boolean): string[] {
  const tokens = blob.split(/[\r\n,;]+/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const hasPlus = t.startsWith("+");
    const digits = t.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    if (!allowDuplicates) {
      if (seen.has(digits)) continue;
      seen.add(digits);
    }
    out.push(hasPlus ? `+${digits}` : digits);
  }
  return out;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function renderBody(text: string): string {
  return escapeHtml(text)
    .replace(/\{\{(\d+)\}\}/g, '<span class="rounded bg-amber-100 px-1 text-amber-800">{{$1}}</span>')
    .replace(/\n/g, "<br/>");
}

export default function CreateBroadcastPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [rawNumbers, setRawNumbers] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [allowDuplicates, setAllowDuplicates] = useState<"Yes" | "No">("No");
  const [labels, setLabels] = useState("");
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [picking, setPicking] = useState(false);
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");
  const [scheduleAt, setScheduleAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        const rows = await api.get<TemplateLite[]>("/api/v1/templates");
        setTemplates(rows.filter((t) => t.status === "APPROVED"));
      } catch {
        setTemplates([]);
      }
    })();
  }, [user]);

  const numbers = useMemo(
    () => parseNumbers(rawNumbers, allowDuplicates === "Yes"),
    [rawNumbers, allowDuplicates],
  );
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) ?? null,
    [templates, templateId],
  );

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawNumbers(String(reader.result ?? ""));
      setFileName(file.name);
    };
    reader.readAsText(file);
  }

  const stepValid = [
    name.trim().length > 0,
    numbers.length > 0,
    Boolean(templateId),
    true,
    sendMode === "now" || Boolean(scheduleAt),
  ];
  const canContinue = stepValid[step];

  async function submit() {
    setErr(null);
    if (!name.trim()) return setErr("Broadcast name is required.");
    if (numbers.length === 0) return setErr("Upload at least one valid recipient number.");
    if (!templateId) return setErr("Choose a message template.");
    if (sendMode === "schedule" && !scheduleAt) return setErr("Pick a schedule date/time.");

    setBusy(true);
    try {
      const audience = {
        numbers,
        allowDuplicates: allowDuplicates === "Yes",
        labels: labels.split(",").map((s) => s.trim()).filter(Boolean),
      };
      const created = await api.post<{ id: string }>("/api/v1/campaigns", {
        name: name.trim(),
        type: "BROADCAST",
        templateId,
        audience,
        ...(sendMode === "schedule" ? { scheduledFor: new Date(scheduleAt).toISOString() } : {}),
      });
      if (sendMode === "now") {
        await api.post(`/api/v1/campaigns/${created.id}/send`, {});
      }
      router.push("/campaigns");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to create broadcast.");
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <nav className="mb-1 text-xs text-slate-400">
          <Link href="/campaigns" className="hover:text-slate-600">
            WhatsApp
          </Link>{" "}
          / <span className="text-slate-600">Create Broadcast</span>
        </nav>
        <h1 className="text-2xl font-semibold tracking-tight">WhatsApp Create Broadcast</h1>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-[220px,1fr,300px]">
        {/* Stepper */}
        <ol className="space-y-1">
          {STEPS.map((s, i) => {
            const done = i < step && stepValid[i];
            const active = i === step;
            return (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => i <= step && setStep(i)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left"
                >
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${
                      done
                        ? "bg-emerald-500 text-white"
                        : active
                          ? "bg-blue-500 text-white"
                          : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {done ? "✓" : i + 1}
                  </span>
                  <span className={`text-xs ${active ? "font-semibold text-slate-800" : "text-slate-500"}`}>
                    {s.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {/* Step body */}
        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          {step === 0 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">Broadcast Name</h2>
              <input
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder="Broadcast Name"
                className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}

          {step === 1 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">Upload Your Recipient Numbers</h2>
              <label className="mt-4 block cursor-pointer rounded-md border border-dashed border-emerald-400 bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-700 hover:bg-emerald-100">
                ⬆ Upload CSV
                <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} className="hidden" />
              </label>
              {fileName && <p className="mt-1 text-[11px] text-slate-400">{fileName}</p>}
              <div className="mt-3 text-left">
                <span className="text-[11px] font-medium text-slate-500">Or paste numbers (one per line)</span>
                <textarea
                  rows={4}
                  value={rawNumbers}
                  onChange={(e) => {
                    setRawNumbers(e.target.value);
                    setFileName(null);
                  }}
                  placeholder={"+919812345678\n15551234567"}
                  className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <p className="mt-2 text-xs font-medium text-slate-600">
                {numbers.length.toLocaleString()} valid recipient{numbers.length === 1 ? "" : "s"}
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">Choose Your Message Template</h2>
              {!picking && !selectedTemplate && (
                <button
                  type="button"
                  onClick={() => setPicking(true)}
                  className="mt-4 rounded-md border border-violet-300 bg-violet-50 px-4 py-2 text-sm font-medium text-violet-800 hover:bg-violet-100"
                >
                  ⊹ Choose Message Template
                </button>
              )}
              {(picking || selectedTemplate) && (
                <div className="mt-4 text-left">
                  <select
                    value={templateId}
                    onChange={(e) => {
                      setTemplateId(e.target.value);
                      setPicking(false);
                    }}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">Select an approved template…</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.language}) · {t.category}
                      </option>
                    ))}
                  </select>
                  {templates.length === 0 && (
                    <p className="mt-2 text-[11px] text-amber-700">
                      No approved templates yet.{" "}
                      <Link href="/templates/create" className="underline">
                        Create one
                      </Link>{" "}
                      and get it approved first.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">Advanced Config</h2>
              <div className="mt-4 space-y-3 text-left">
                <label className="block text-xs font-medium text-slate-600">
                  Labels (comma-separated)
                  <input
                    value={labels}
                    onChange={(e) => setLabels(e.target.value)}
                    placeholder="promo, q2-sale"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
                  Allow Duplicates
                  <select
                    value={allowDuplicates}
                    onChange={(e) => setAllowDuplicates(e.target.value as "Yes" | "No")}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </label>
                <p className="text-[11px] text-slate-400">
                  {allowDuplicates === "No"
                    ? "Duplicate numbers will be collapsed to one message each."
                    : "Duplicate numbers will each receive the message."}
                </p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">Send Broadcast</h2>
              <div className="mt-4 flex items-center justify-center gap-6 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={sendMode === "now"} onChange={() => setSendMode("now")} />
                  Send now
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={sendMode === "schedule"} onChange={() => setSendMode("schedule")} />
                  Schedule broadcast
                </label>
              </div>
              {sendMode === "schedule" && (
                <input
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="mt-3 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              )}
              <div className="mt-5 rounded-md bg-slate-50 p-3 text-left text-xs text-slate-600">
                <div><span className="font-medium">Name:</span> {name || "—"}</div>
                <div><span className="font-medium">Recipients:</span> {numbers.length.toLocaleString()}</div>
                <div><span className="font-medium">Template:</span> {selectedTemplate?.name ?? "—"}</div>
              </div>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy}
                className="mt-5 rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy ? "Sending…" : sendMode === "now" ? "Send Broadcast" : "Schedule Broadcast"}
              </button>
            </div>
          )}

          {/* Prev / Next */}
          <div className="mt-6 flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
              className="grid h-9 w-9 place-items-center rounded-full border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              aria-label="Back"
            >
              ‹
            </button>
            {step < STEPS.length - 1 && (
              <button
                type="button"
                onClick={() => canContinue && setStep((s) => s + 1)}
                disabled={!canContinue}
                className="grid h-9 w-9 place-items-center rounded-full border border-blue-400 text-blue-600 hover:bg-blue-50 disabled:opacity-40"
                aria-label="Next"
              >
                ›
              </button>
            )}
          </div>
        </section>

        {/* Phone preview */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 shadow-sm">
            <div className="mb-2 text-center text-[10px] font-medium uppercase tracking-wide text-slate-400">
              Preview
            </div>
            <div className="mx-auto min-h-[180px] max-w-xs rounded-2xl bg-[#e5ddd5] p-3">
              {selectedTemplate ? (
                <>
                  <div className="rounded-lg rounded-tl-none bg-white p-2.5 text-[13px] leading-snug text-slate-800 shadow-sm">
                    {selectedTemplate.headerType === "TEXT" && selectedTemplate.headerText && (
                      <div className="mb-1 font-semibold text-slate-900">{selectedTemplate.headerText}</div>
                    )}
                    {selectedTemplate.headerType &&
                      selectedTemplate.headerType !== "NONE" &&
                      selectedTemplate.headerType !== "TEXT" && (
                        <div className="mb-1.5 grid h-20 place-items-center rounded-md bg-slate-100 text-[10px] text-slate-400">
                          {selectedTemplate.headerType === "IMAGE"
                            ? "🖼️  Image"
                            : selectedTemplate.headerType === "VIDEO"
                              ? "🎬  Video"
                              : "📄  Document"}
                        </div>
                      )}
                    <div dangerouslySetInnerHTML={{ __html: renderBody(selectedTemplate.bodyText) }} />
                    {selectedTemplate.footerText && (
                      <div className="mt-1 text-[11px] text-slate-400">{selectedTemplate.footerText}</div>
                    )}
                    <div className="mt-1 text-right text-[9px] text-slate-400">12:30 PM</div>
                  </div>
                  {selectedTemplate.buttons && selectedTemplate.buttons.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {selectedTemplate.buttons.map((b, i) => (
                        <div
                          key={i}
                          className="rounded-lg bg-white py-1.5 text-center text-[12px] font-medium text-[#1f8aff] shadow-sm"
                        >
                          {BTN_ICON[b.type] ?? ""}
                          {b.text || "Button"}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-12 text-center text-[11px] text-slate-400">
                  Pick a template to preview the message.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </DashboardShell>
  );
}
