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
  const tokens = blob
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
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

function parseLocalScheduleTime(value: string): Date | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  // The browser normalizes nonexistent wall-clock times during a DST jump.
  const wallClock = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return wallClock.toISOString().slice(0, 16) === value ? date : null;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function templateVariables(template: TemplateLite | null): number[] {
  return [...new Set(Array.from((template?.bodyText ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g), (match) => Number(match[1])))].sort((a, b) => a - b);
}

function renderBody(text: string, values: string[]): string {
  return escapeHtml(text)
    .replace(
      /\{\{\s*(\d+)\s*\}\}/g,
      (_, variable: string) => values[Number(variable) - 1]?.trim()
        ? escapeHtml(values[Number(variable) - 1])
        : `<span class="rounded bg-amber-100 px-1 text-amber-800">{{${variable}}}</span>`,
    )
    .replace(/\n/g, "<br/>");
}

function TemplateVariableFields({ variables, values, onChange }: { variables: number[]; values: string[]; onChange: (values: string[]) => void }) {
  if (variables.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs text-slate-600">Set the actual message values. These apply to every recipient in this variant.</p>
      {variables.map((number) => (
        <label key={number} className="block text-xs font-medium text-slate-700">
          {`Message value {{${number}}}`}
          <input
            value={values[number - 1] ?? ""}
            maxLength={1024}
            onChange={(event) => {
              const next = [...values];
              next[number - 1] = event.target.value;
              onChange(next);
            }}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
      ))}
    </div>
  );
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
  const [valuesA, setValuesA] = useState<string[]>([]);
  const [abEnabled, setAbEnabled] = useState(false);
  const [templateBId, setTemplateBId] = useState("");
  const [valuesB, setValuesB] = useState<string[]>([]);
  const [allocationA, setAllocationA] = useState(50);
  const [previewVariant, setPreviewVariant] = useState<"A" | "B">("A");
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
  const selectedTemplateB = useMemo(
    () => templates.find((template) => template.id === templateBId) ?? null,
    [templates, templateBId],
  );
  const previewTemplate =
    previewVariant === "B" && abEnabled ? selectedTemplateB : selectedTemplate;
  const variablesA = templateVariables(selectedTemplate);
  const variablesB = templateVariables(selectedTemplateB);
  const valuesAComplete = variablesA.every((number, index) => number === index + 1 && valuesA[number - 1]?.trim());
  const valuesBComplete = variablesB.every((number, index) => number === index + 1 && valuesB[number - 1]?.trim());
  const scheduleDate = parseLocalScheduleTime(scheduleAt);
  const scheduleValid = scheduleDate !== null && scheduleDate.getTime() > Date.now();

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
    Boolean(selectedTemplate) && valuesAComplete,
    !abEnabled ||
      (numbers.length >= 2 &&
        Boolean(selectedTemplateB) && valuesBComplete &&
        templateBId !== templateId),
    sendMode === "now" || scheduleValid,
  ];
  const canContinue = stepValid[step];

  async function submit() {
    setErr(null);
    if (!name.trim()) return setErr("Broadcast name is required.");
    if (numbers.length === 0)
      return setErr("Upload at least one valid recipient number.");
    if (!selectedTemplate || !valuesAComplete) return setErr("Choose an approved template and fill in each message value.");
    if (abEnabled && numbers.length < 2)
      return setErr("An A/B test needs at least two valid recipients.");
    if (abEnabled && (!selectedTemplateB || templateBId === templateId || !valuesBComplete))
      return setErr("Choose a different approved template and fill in each message value for Variant B.");
    let scheduledFor: string | undefined;
    if (sendMode === "schedule") {
      if (!scheduleDate || scheduleDate.getTime() <= Date.now()) {
        return setErr("Choose a valid date and time in the future.");
      }
      scheduledFor = scheduleDate.toISOString();
    }

    setBusy(true);
    try {
      const audience = {
        numbers,
        allowDuplicates: allowDuplicates === "Yes",
        labels: labels
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      if (abEnabled) {
        const experiment = await api.post<{
          groupId: string;
          variants: Array<{ id: string }>;
        }>("/api/v1/campaigns/experiments", {
          name: name.trim(),
          templateAId: templateId,
          templateBId,
          bodyParamsA: variablesA.map((number) => valuesA[number - 1].trim()),
          bodyParamsB: variablesB.map((number) => valuesB[number - 1].trim()),
          allocationA,
          audience,
          scheduledFor,
        });
        if (sendMode === "now" && experiment.variants[0]) {
          await api.post(
            `/api/v1/campaigns/${experiment.variants[0].id}/experiment/send`,
            {},
          );
        }
      } else {
        const created = await api.post<{ id: string }>("/api/v1/campaigns", {
          name: name.trim(),
          type: "BROADCAST",
          templateId,
          audience: { ...audience, bodyParams: variablesA.map((number) => valuesA[number - 1].trim()) },
          scheduledFor,
        });
        if (sendMode === "now") {
          await api.post(`/api/v1/campaigns/${created.id}/send`, {});
        }
      }
      router.push("/campaigns");
    } catch (e) {
      setErr(
        e instanceof ApiClientError ? e.message : "Failed to create broadcast.",
      );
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
        <h1 className="text-2xl font-semibold tracking-tight">
          WhatsApp Create Broadcast
        </h1>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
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
                  <span
                    className={`text-xs ${active ? "font-semibold text-slate-800" : "text-slate-500"}`}
                  >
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
              <h2 className="text-lg font-semibold text-slate-800">
                Broadcast Name
              </h2>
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
              <h2 className="text-lg font-semibold text-slate-800">
                Upload Your Recipient Numbers
              </h2>
              <label className="mt-4 block cursor-pointer rounded-md border border-dashed border-emerald-400 bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-700 hover:bg-emerald-100">
                ⬆ Upload CSV
                <input
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  onChange={onFile}
                  className="hidden"
                />
              </label>
              {fileName && (
                <p className="mt-1 text-[11px] text-slate-400">{fileName}</p>
              )}
              <div className="mt-3 text-left">
                <span className="text-[11px] font-medium text-slate-500">
                  Or paste numbers (one per line)
                </span>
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
                {numbers.length.toLocaleString()} valid recipient
                {numbers.length === 1 ? "" : "s"}
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">
                Choose Your Message Template
              </h2>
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
                      setValuesA([]);
                      setTemplateBId((current) =>
                        current === e.target.value ? "" : current,
                      );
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
                  <TemplateVariableFields variables={variablesA} values={valuesA} onChange={setValuesA} />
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
              <h2 className="text-lg font-semibold text-slate-800">
                Advanced Config
              </h2>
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
                    onChange={(e) =>
                      setAllowDuplicates(e.target.value as "Yes" | "No")
                    }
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
                <div className="rounded-2xl border border-[#dedbea] bg-[#f8f7ff] p-4">
                  <label className="flex cursor-pointer items-start justify-between gap-4">
                    <span>
                      <span className="block text-sm font-semibold text-[#1f1d49]">
                        A/B experiment
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-[#777783]">
                        Split recipients without overlap, compare performance,
                        and select a statistically supported winner.
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={abEnabled}
                      onChange={(event) => {
                        setAbEnabled(event.target.checked);
                        setPreviewVariant("A");
                      }}
                      className="mt-1 h-5 w-5 rounded border-[#c9c5dd] text-[#5c52d6]"
                    />
                  </label>

                  {abEnabled ? (
                    <div className="mt-4 space-y-4 border-t border-[#e6e3f2] pt-4">
                      <label className="block text-xs font-semibold text-[#656273]">
                        Variant B template
                        <select
                          value={templateBId}
                          onChange={(event) => {
                            setTemplateBId(event.target.value);
                            setValuesB([]);
                          }}
                          className="nx-input mt-1"
                        >
                          <option value="">
                            Select a different approved template…
                          </option>
                          {templates
                            .filter((template) => template.id !== templateId)
                            .map((template) => (
                              <option key={template.id} value={template.id}>
                                {template.name} ({template.language})
                              </option>
                            ))}
                        </select>
                      </label>
                      <TemplateVariableFields variables={variablesB} values={valuesB} onChange={setValuesB} />
                      <label className="block text-xs font-semibold text-[#656273]">
                        Audience allocation
                        <input
                          type="range"
                          min={10}
                          max={90}
                          step={5}
                          value={allocationA}
                          onChange={(event) =>
                            setAllocationA(Number(event.target.value))
                          }
                          className="mt-3 w-full accent-[#5c52d6]"
                        />
                        <span className="mt-2 flex justify-between text-xs font-medium text-[#777783]">
                          <span>Variant A · {allocationA}%</span>
                          <span>Variant B · {100 - allocationA}%</span>
                        </span>
                      </label>
                      {numbers.length < 2 ? (
                        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                          Add at least two recipients to run an experiment.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="mx-auto max-w-md text-center">
              <h2 className="text-lg font-semibold text-slate-800">
                Send Broadcast
              </h2>
              <div className="mt-4 flex items-center justify-center gap-6 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={sendMode === "now"}
                    onChange={() => setSendMode("now")}
                  />
                  Send now
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={sendMode === "schedule"}
                    onChange={() => setSendMode("schedule")}
                  />
                  Schedule broadcast
                </label>
              </div>
              {sendMode === "schedule" && (
                <div className="mt-3">
                  <label className="block text-sm font-medium text-slate-700" htmlFor="broadcast-schedule">
                    Date and time
                  </label>
                  <input
                    id="broadcast-schedule"
                    type="datetime-local"
                    value={scheduleAt}
                    aria-describedby="broadcast-schedule-hint"
                    aria-invalid={Boolean(scheduleAt) && !scheduleValid}
                    onChange={(event) => {
                      setScheduleAt(event.target.value);
                      setErr(null);
                    }}
                    className="mt-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                  <p id="broadcast-schedule-hint" className="mt-2 text-xs text-slate-600">
                    Times use your browser time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
                  </p>
                  {scheduleValid && scheduleDate && (
                    <p className="mt-1 text-xs font-medium text-slate-700">
                      Scheduled for {scheduleDate.toLocaleString(undefined, {
                        month: "short", day: "numeric", year: "numeric",
                        hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset",
                      })}.
                    </p>
                  )}
                  {scheduleAt && !scheduleValid && (
                    <p className="mt-1 text-xs text-rose-700">Choose a valid date and time in the future.</p>
                  )}
                </div>
              )}
              <div className="mt-5 rounded-md bg-slate-50 p-3 text-left text-xs text-slate-600">
                <div>
                  <span className="font-medium">Name:</span> {name || "—"}
                </div>
                <div>
                  <span className="font-medium">Recipients:</span>{" "}
                  {numbers.length.toLocaleString()}
                </div>
                <div>
                  <span className="font-medium">Template A:</span>{" "}
                  {selectedTemplate?.name ?? "—"}
                </div>
                {abEnabled ? (
                  <>
                    <div>
                      <span className="font-medium">Template B:</span>{" "}
                      {selectedTemplateB?.name ?? "—"}
                    </div>
                    <div>
                      <span className="font-medium">Split:</span> {allocationA}%
                      / {100 - allocationA}%
                    </div>
                  </>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy || !canContinue}
                className="mt-5 rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy
                  ? sendMode === "now" ? "Sending…" : "Scheduling…"
                  : sendMode === "now"
                    ? "Send Broadcast"
                    : "Schedule Broadcast"}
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
              {abEnabled ? (
                <span className="inline-flex rounded-lg border border-slate-200 bg-white p-1 normal-case tracking-normal">
                  {(["A", "B"] as const).map((variant) => (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => setPreviewVariant(variant)}
                      className={`rounded-md px-3 py-1 text-[10px] font-bold ${
                        previewVariant === variant
                          ? "bg-[#5c52d6] text-white"
                          : "text-slate-500"
                      }`}
                    >
                      Variant {variant}
                    </button>
                  ))}
                </span>
              ) : (
                "Preview"
              )}
            </div>
            <div className="mx-auto min-h-[180px] max-w-xs rounded-2xl bg-[#e5ddd5] p-3">
              {previewTemplate ? (
                <>
                  <div className="rounded-lg rounded-tl-none bg-white p-2.5 text-[13px] leading-snug text-slate-800 shadow-sm">
                    {previewTemplate.headerType === "TEXT" &&
                      previewTemplate.headerText && (
                        <div className="mb-1 font-semibold text-slate-900">
                          {previewTemplate.headerText}
                        </div>
                      )}
                    {previewTemplate.headerType &&
                      previewTemplate.headerType !== "NONE" &&
                      previewTemplate.headerType !== "TEXT" && (
                        <div className="mb-1.5 grid h-20 place-items-center rounded-md bg-slate-100 text-[10px] text-slate-400">
                          {previewTemplate.headerType === "IMAGE"
                            ? "🖼️  Image"
                            : previewTemplate.headerType === "VIDEO"
                              ? "🎬  Video"
                              : "📄  Document"}
                        </div>
                      )}
                    <div
                      dangerouslySetInnerHTML={{
                        __html: renderBody(previewTemplate.bodyText, previewVariant === "B" && abEnabled ? valuesB : valuesA),
                      }}
                    />
                    {previewTemplate.footerText && (
                      <div className="mt-1 text-[11px] text-slate-400">
                        {previewTemplate.footerText}
                      </div>
                    )}
                    <div className="mt-1 text-right text-[9px] text-slate-400">
                      12:30 PM
                    </div>
                  </div>
                  {previewTemplate.buttons &&
                    previewTemplate.buttons.length > 0 && (
                      <div className="mt-1.5 space-y-1">
                        {previewTemplate.buttons.map((b, i) => (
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
