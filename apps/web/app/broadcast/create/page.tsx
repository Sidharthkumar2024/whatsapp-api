"use client";

import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Permissions, RolePermissions } from "@nexaflow/shared";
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

const STEPS = ["Details", "Audience", "Message", "Review"] as const;
const STEP_DESCRIPTIONS = ["Name and timing", "Who receives it", "Template and message values", "Check before sending"] as const;
const CAMPAIGNS_PATH = "/dashboard/campaigns";
const MAX_RECIPIENTS = 100_000;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MIN_REPEAT_RUNS = 2;
const MAX_REPEAT_RUNS = 12;
const REPEAT_FREQUENCIES = { DAILY: "Daily", WEEKLY: "Weekly" } as const;
type RepeatFrequency = keyof typeof REPEAT_FREQUENCIES;

interface ContactGroup {
  id: string;
  name: string;
  memberCount: number;
}

function parseNumbers(blob: string) {
  const unique = new Map<string, string>();
  let invalid = 0;
  let duplicates = 0;
  for (const token of blob.split(/[\r\n,;]+/)) {
    const value = token.trim().replace(/^"|"$/g, "");
    if (!value || /^(phone(?: number)?|mobile(?: number)?|whatsapp(?: number)?|number)$/i.test(value)) continue;
    const digits = value.replace(/\D/g, "");
    if (!/^\+?[\d\s().-]+$/.test(value) || digits.length < 7 || digits.length > 15) {
      invalid += 1;
    } else if (unique.has(digits)) {
      duplicates += 1;
    } else {
      unique.set(digits, value.startsWith("+") ? `+${digits}` : digits);
    }
  }
  return { numbers: [...unique.values()], invalid, duplicates };
}

function parseLocalScheduleTime(value: string): Date | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  // The browser normalizes nonexistent wall-clock times during a DST jump.
  const wallClock = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return wallClock.toISOString().slice(0, 16) === value ? date : null;
}

function formatScheduleTime(date: Date) {
  return date.toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset",
  });
}

function repeatDates(firstLocalTime: string, frequency: RepeatFrequency, totalRuns: number) {
  const calendarTime = new Date(`${firstLocalTime}Z`);
  const stepDays = frequency === "DAILY" ? 1 : 7;
  return Array.from({ length: totalRuns }, () => {
    const runTime = parseLocalScheduleTime(calendarTime.toISOString().slice(0, 16));
    calendarTime.setUTCDate(calendarTime.getUTCDate() + stepDays);
    return runTime;
  });
}

function templateVariables(template: TemplateLite | null): number[] {
  return [...new Set(Array.from((template?.bodyText ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g), (match) => Number(match[1])))].sort((a, b) => a - b);
}

function MessagePreviewBody({ body, values }: { body: string; values: string[] }) {
  return <div className="whitespace-pre-wrap break-words">
    {body.split(/(\{\{\s*\d+\s*\}\})/).map((part, index) => {
      const variable = part.match(/^\{\{\s*(\d+)\s*\}\}$/);
      if (!variable) return part;
      return values[Number(variable[1]) - 1]?.trim() || <mark key={index} className="rounded bg-amber-100 px-1 text-amber-800">{part}</mark>;
    })}
  </div>;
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
            className="nx-input mt-1 min-h-11"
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
  const [audienceMode, setAudienceMode] = useState<"group" | "numbers">("group");
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [groupId, setGroupId] = useState("");
  const [groupState, setGroupState] = useState<"loading" | "ready" | "error">("loading");
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [valuesA, setValuesA] = useState<string[]>([]);
  const [abEnabled, setAbEnabled] = useState(false);
  const [templateBId, setTemplateBId] = useState("");
  const [valuesB, setValuesB] = useState<string[]>([]);
  const [allocationA, setAllocationA] = useState(50);
  const [previewVariant, setPreviewVariant] = useState<"A" | "B">("A");
  const [templateState, setTemplateState] = useState<"loading" | "ready" | "error">("loading");
  const [sendMode, setSendMode] = useState<"now" | "schedule" | "draft">("draft");
  const [confirmed, setConfirmed] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [recurrenceEnabledFor, setRecurrenceEnabledFor] = useState<string | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<RepeatFrequency>("WEEKLY");
  const [repeatRuns, setRepeatRuns] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [savedDraft, setSavedDraft] = useState(false);
  const submission = useRef(false);
  const activeHeading = useRef<HTMLHeadingElement>(null);
  const userId = user?.id;
  const recurrenceEnabled = recurrenceEnabledFor === userId;

  const loadTemplates = useCallback(async (signal?: AbortSignal) => {
    setTemplateState("loading");
    try {
      const rows = await api.get<TemplateLite[]>("/api/v1/templates", { signal });
      if (!signal?.aborted) {
        setTemplates(rows.filter((template) => template.status === "APPROVED"));
        setTemplateState("ready");
      }
    } catch {
      if (!signal?.aborted) setTemplateState("error");
    }
  }, []);

  const loadGroups = useCallback(async (signal?: AbortSignal) => {
    setGroupState("loading");
    try {
      const rows = await api.get<ContactGroup[]>("/api/v1/contact-groups", { signal });
      if (!signal?.aborted) {
        setGroups(rows);
        setGroupState("ready");
      }
    } catch {
      if (!signal?.aborted) setGroupState("error");
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void loadTemplates(controller.signal);
    void loadGroups(controller.signal);
    void api.get<{ recurrenceEnabled: boolean }>("/api/v1/campaigns/capabilities", {
      signal: controller.signal,
      cache: "no-store",
    }).then(({ recurrenceEnabled }) => {
      if (!controller.signal.aborted) setRecurrenceEnabledFor(recurrenceEnabled === true ? userId : null);
    }).catch(() => {
      if (!controller.signal.aborted) setRecurrenceEnabledFor(null);
    });
    return () => controller.abort();
  }, [loadGroups, loadTemplates, userId]);

  const { numbers, invalid, duplicates } = useMemo(() => parseNumbers(rawNumbers), [rawNumbers]);
  const selectedGroup = groups.find((group) => group.id === groupId);
  const audienceSize = audienceMode === "numbers" ? numbers.length : (selectedGroup?.memberCount ?? 0);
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
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const isRecurring = sendMode === "schedule" && repeat;
  const totalRuns = Number(repeatRuns);
  const repeatRunsValid = Number.isInteger(totalRuns) && totalRuns >= MIN_REPEAT_RUNS && totalRuns <= MAX_REPEAT_RUNS;
  const scheduledRuns = isRecurring && scheduleValid && repeatRunsValid ? repeatDates(scheduleAt, frequency, totalRuns) : [];
  const hasSkippedRunTime = scheduledRuns.includes(null);
  const nextAudienceCheck = audienceMode === "group"
    ? "Current group membership and recipient eligibility are checked before each run."
    : "Each run uses the same list and checks recipient eligibility again before sending.";

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFileError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setFileError("Choose a one-column CSV under 4 MB.");
      return;
    }
    setFileLoading(true);
    try {
      const contents = await file.text();
      if (contents.split(/\r?\n/).some((line) => line.includes(",") || line.includes(";"))) {
        setFileError("Upload a CSV with one phone-number column. For multiple columns, copy the phone numbers and paste them below.");
        return;
      }
      setRawNumbers(contents);
      setFileName(file.name);
    } catch {
      setFileError("The file could not be read. Try again or paste the numbers.");
    } finally {
      setFileLoading(false);
    }
  }

  const audienceValid = audienceMode === "numbers"
    ? !fileLoading && numbers.length > 0 && numbers.length <= MAX_RECIPIENTS
    : groupState === "ready" && audienceSize > 0;
  const stepValid = [
    name.trim().length > 0 && (sendMode !== "schedule" || scheduleValid) && (!isRecurring || (recurrenceEnabled && repeatRunsValid && !hasSkippedRunTime)),
    audienceValid,
    templateState === "ready" && Boolean(selectedTemplate) && valuesAComplete &&
      (!abEnabled || (audienceSize >= 2 && Boolean(selectedTemplateB) && valuesBComplete && templateBId !== templateId)),
    sendMode === "draft" || confirmed,
  ];
  const canContinue = stepValid[step];

  function goToStep(next: number) {
    setConfirmed(false);
    setErr(null);
    setStep(next);
    requestAnimationFrame(() => activeHeading.current?.focus());
  }

  async function submit() {
    if (submission.current || savedDraft) return;
    let scheduledFor: string | undefined;
    if (sendMode === "schedule") {
      if (!scheduleDate || scheduleDate.getTime() <= Date.now()) {
        goToStep(0);
        setErr("Choose a valid date and time in the future.");
        return;
      }
      scheduledFor = scheduleDate.toISOString();
    }

    if (!stepValid.every(Boolean)) return;
    submission.current = true;
    setBusy(true);
    setErr(null);
    let draftCreated = false;
    try {
      const audience = audienceMode === "group" ? { groupIds: [groupId] } : { numbers };
      let dispatchPath: string;
      if (abEnabled) {
        const experiment = await api.post<{ variants: Array<{ id: string }> }>("/api/v1/campaigns/experiments", {
          name: name.trim(),
          templateAId: templateId,
          templateBId,
          bodyParamsA: variablesA.map((number) => valuesA[number - 1].trim()),
          bodyParamsB: variablesB.map((number) => valuesB[number - 1].trim()),
          allocationA,
          audience,
          scheduledFor,
        });
        draftCreated = true;
        const variant = experiment.variants[0];
        if (!variant) throw new Error("The experiment was saved, but no variant was returned.");
        dispatchPath = `/api/v1/campaigns/${variant.id}/experiment/send`;
      } else {
        const created = await api.post<{ id: string }>("/api/v1/campaigns", {
          name: name.trim(),
          type: "BROADCAST",
          templateId,
          audience: { ...audience, bodyParams: variablesA.map((number) => valuesA[number - 1].trim()) },
          scheduledFor,
          ...(isRecurring ? { recurrence: { frequency, totalRuns, timeZone } } : {}),
        });
        draftCreated = true;
        dispatchPath = `/api/v1/campaigns/${created.id}/send`;
      }
      if (sendMode === "now") await api.post(dispatchPath, {});
      router.push(CAMPAIGNS_PATH);
    } catch (error) {
      setSavedDraft(draftCreated);
      setErr(error instanceof ApiClientError ? error.message : "The broadcast could not be submitted.");
    } finally {
      setBusy(false);
      submission.current = false;
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }
  const canCreateTemplate = RolePermissions[user.role].includes(Permissions.TEMPLATE_SUBMIT);

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <Link href={CAMPAIGNS_PATH} className="text-sm font-semibold text-[#5c52d6] hover:underline">Back to campaigns</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">New campaign</h1>
        <p className="mt-1 text-sm text-slate-600">Send an approved WhatsApp template to a selected audience.</p>
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {savedDraft && <p className="mb-1 font-semibold">The draft is saved. Check Campaigns before sending again.</p>}
          <p>{err}</p>
          {savedDraft && <Link href={CAMPAIGNS_PATH} className="mt-2 inline-block font-semibold underline">Open campaigns</Link>}
        </div>
      )}

      <ol aria-label="Broadcast steps" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button type="button" disabled={index > step || busy || savedDraft}
              aria-label={label}
              aria-describedby={`broadcast-step-description-${index}`}
              aria-current={index === step ? "step" : undefined}
              onClick={() => goToStep(index)}
              className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold ${index === step ? "border-[#bdb8f2] bg-[#eeecff] text-[#4236a5]" : "border-slate-200 bg-white text-slate-600"} disabled:cursor-default`}>
              <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs text-[#5c52d6]">{index < step && stepValid[index] ? "✓" : index + 1}</span>
              <span className="min-w-0">
                <span className="block">{label}</span>
                <span id={`broadcast-step-description-${index}`} className="mt-0.5 block text-xs font-normal leading-tight text-[var(--nx-muted)]">{STEP_DESCRIPTIONS[index]}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="broadcast-step" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 ref={activeHeading} id="broadcast-step" tabIndex={-1} className="text-lg font-semibold text-slate-900">{STEPS[step]}</h2>
          <fieldset disabled={busy || savedDraft} className="mt-4 min-w-0 space-y-4">
            {step === 0 && (
              <>
                <label className="block text-sm font-semibold text-slate-700">
                  Broadcast name
                  <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} className="nx-input mt-1 min-h-11" placeholder="e.g. December appointment offer" />
                </label>
                <p className="text-xs text-slate-600">This name is only visible to your team.</p>
                <fieldset className="space-y-2 rounded-xl border border-slate-200 px-3 pb-3">
                  <legend className="px-1 text-sm font-semibold text-slate-700">When should it go out?</legend>
                  {([["draft", "Save as draft"], ["now", "Send now"], ["schedule", "Schedule"]] as const).map(([value, label]) => (
                    <label key={value} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-sm text-slate-700 hover:bg-slate-50">
                      <input type="radio" name="broadcast-timing" checked={sendMode === value} onChange={() => {
                        setSendMode(value);
                        if (value !== "schedule") setRepeat(false);
                      }} className="accent-[#5c52d6]" />
                      {label}
                    </label>
                  ))}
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
                    className="nx-input mt-1 min-h-11"
                  />
                  <p id="broadcast-schedule-hint" className="mt-2 text-xs text-slate-600">
                    Times use your browser time zone ({timeZone}).
                  </p>
                  {scheduleValid && scheduleDate && (
                    <p className="mt-1 text-xs font-medium text-slate-700">
                      Scheduled for {formatScheduleTime(scheduleDate)}.
                    </p>
                  )}
                  {scheduleAt && !scheduleValid && (
                    <p className="mt-1 text-xs text-rose-700">Choose a valid date and time in the future.</p>
                  )}
                  {recurrenceEnabled && <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                      <input type="checkbox" checked={repeat} onChange={(event) => {
                        const enabled = event.target.checked;
                        setRepeat(enabled);
                        if (enabled) {
                          setAbEnabled(false);
                          setPreviewVariant("A");
                        }
                      }} className="accent-[#5c52d6]" />
                      Repeat this broadcast
                    </label>
                    {isRecurring && (
                      <>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="block text-sm font-medium text-slate-700">
                            Repeat frequency
                            <select value={frequency} onChange={(event) => setFrequency(event.target.value === "DAILY" ? "DAILY" : "WEEKLY")} className="nx-input mt-1 min-h-11">
                              <option value="DAILY">Daily</option>
                              <option value="WEEKLY">Weekly</option>
                            </select>
                          </label>
                          <label className="block text-sm font-medium text-slate-700">
                            Total runs
                            <input
                              type="number"
                              min={MIN_REPEAT_RUNS}
                              max={MAX_REPEAT_RUNS}
                              step={1}
                              required
                              value={repeatRuns}
                              onChange={(event) => setRepeatRuns(event.target.value)}
                              aria-describedby="broadcast-repeat-hint"
                              aria-invalid={Boolean(repeatRuns) && !repeatRunsValid}
                              className="nx-input mt-1 min-h-11"
                            />
                          </label>
                        </div>
                        <p id="broadcast-repeat-hint" className="text-xs text-slate-600">
                          Choose {MIN_REPEAT_RUNS}–{MAX_REPEAT_RUNS} runs, including the first send. Each run counts toward your campaign allowance.
                        </p>
                        {hasSkippedRunTime && (
                          <p role="alert" className="text-xs text-rose-700">
                            A run lands at a time skipped by daylight saving. Choose a different time.
                          </p>
                        )}
                      </>
                    )}
                  </div>}
                </div>
              )}
                </fieldset>
              </>
            )}

            {step === 1 && (
              <>
                <p className="text-sm text-slate-600">Choose recipients who agreed to receive WhatsApp messages from your business. Contacts who opted out are skipped.</p>
                {isRecurring && <p className="text-sm text-slate-600">{nextAudienceCheck}</p>}
                <fieldset className="space-y-2">
                  <legend className="sr-only">Audience source</legend>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input type="radio" name="broadcast-audience" checked={audienceMode === "group"} onChange={() => setAudienceMode("group")} className="accent-[#5c52d6]" />
                    Saved contact group
                  </label>
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input type="radio" name="broadcast-audience" checked={audienceMode === "numbers"} onChange={() => setAudienceMode("numbers")} className="accent-[#5c52d6]" />
                    Paste numbers or upload CSV
                  </label>
                </fieldset>
                {audienceMode === "group" ? (
                  <div>
                    {groupState === "loading" ? <p role="status" className="text-sm text-slate-600">Loading contact groups…</p>
                      : groupState === "error" ? <p role="alert" className="text-sm text-red-700">Contact groups could not be loaded. <button type="button" onClick={() => void loadGroups()} className="underline">Try again</button></p>
                      : groups.length ? (
                        <div>
                          <label htmlFor="broadcast-contact-group" className="block text-sm font-semibold text-slate-700">Contact group</label>
                          <select id="broadcast-contact-group" value={groupId} onChange={(event) => setGroupId(event.target.value)} className="nx-input mt-1 min-h-11">
                            <option value="">Select a group</option>
                            {groups.map((group) => <option key={group.id} value={group.id} disabled={!group.memberCount}>{group.name} · {group.memberCount.toLocaleString()} contacts</option>)}
                          </select>
                        </div>
                      ) : <p className="text-sm text-slate-600">You have no contact groups yet. <Link href="/contact-groups" className="font-semibold text-[#5c52d6] underline">Manage contact groups</Link></p>}
                    {selectedGroup && <p className="mt-2 text-xs text-slate-600">This count includes all group members. Eligibility is checked before sending.</p>}
                  </div>
                ) : (
                  <>
                    <label className="block text-sm font-semibold text-slate-700">
                      Recipient phone numbers
                      <textarea rows={5} value={rawNumbers} onChange={(event) => { setRawNumbers(event.target.value); setFileName(null); setFileError(null); }}
                        aria-describedby="broadcast-numbers-hint" placeholder={"+919812345678\n+15551234567"} className="nx-input mt-1 w-full py-2 font-mono" />
                    </label>
                    <p id="broadcast-numbers-hint" className="text-xs text-slate-600">Include the country code. Separate numbers with a new line or comma.</p>
                    <label className="block text-sm font-semibold text-slate-700">
                      Upload one-column CSV
                      <input type="file" accept=".csv,text/csv,text/plain" onChange={(event) => void onFile(event)} disabled={fileLoading}
                        className="mt-1 block max-w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#eeecff] file:px-3 file:py-2 file:font-semibold file:text-[#4236a5]" />
                    </label>
                    {fileLoading && <p role="status" className="text-sm text-slate-600">Reading file…</p>}
                    {fileError && <p role="alert" className="text-sm text-red-700">{fileError}</p>}
                    {fileName && <p className="text-xs text-slate-600">Loaded {fileName}</p>}
                    <p role="status" className="text-sm font-medium text-slate-700">
                      {numbers.length.toLocaleString()} unique {numbers.length === 1 ? "number" : "numbers"}
                      {duplicates > 0 && ` · ${duplicates.toLocaleString()} ${duplicates === 1 ? "duplicate" : "duplicates"} removed`}
                      {invalid > 0 && ` · ${invalid.toLocaleString()} invalid ${invalid === 1 ? "entry" : "entries"} skipped`}
                    </p>
                    {numbers.length > MAX_RECIPIENTS && <p role="alert" className="text-sm text-red-700">Use at most 100,000 numbers per broadcast.</p>}
                  </>
                )}
              </>
            )}

            {step === 2 && (
              <>
                {templateState === "loading" ? <p role="status" className="text-sm text-slate-600">Loading approved templates…</p>
                  : templateState === "error" ? <p role="alert" className="text-sm text-red-700">Templates could not be loaded. <button type="button" onClick={() => void loadTemplates()} className="underline">Try again</button></p>
                  : templates.length ? (
                    <>
                      <label className="block text-sm font-semibold text-slate-700">
                        Approved WhatsApp template
                        <select value={templateId} onChange={(event) => {
                          setTemplateId(event.target.value);
                          setValuesA([]);
                          if (templateBId === event.target.value) { setTemplateBId(""); setValuesB([]); }
                        }} className="nx-input mt-1 min-h-11">
                          <option value="">Select an approved template</option>
                          {templates.map((template) => <option key={template.id} value={template.id}>{template.name} · {template.language} · {template.category}</option>)}
                        </select>
                      </label>
                      <TemplateVariableFields variables={variablesA} values={valuesA} onChange={setValuesA} />
                {isRecurring ? (
                  <p className="text-xs text-slate-600">Recurring broadcasts use one template. A/B experiments are available for one-time broadcasts.</p>
                ) : (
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
                          className="nx-input mt-1 min-h-11"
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
                      {audienceSize < 2 ? (
                        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                          Add at least two recipients to run an experiment.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                )}
                    </>
                  ) : (
                    <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
                      <p className="font-semibold text-[var(--nx-text)]">No approved templates yet</p>
                      <p className="mt-1 text-sm text-[var(--nx-muted)]">{canCreateTemplate
                        ? "Choose a starter or create a template, then submit it to Meta for approval. Keep this campaign open while you work on your template."
                        : "You can preview templates in the library. Ask an account owner to submit a template for Meta approval."}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link href="/templates?view=library" target="_blank" rel="noreferrer" className="nx-workspace-button min-h-9">Open template library</Link>
                        {canCreateTemplate && <Link href="/templates/create" target="_blank" rel="noreferrer" className="nx-workspace-button min-h-9">Create a template</Link>}
                        <button type="button" onClick={() => void loadTemplates()} className="nx-workspace-button min-h-9">Refresh templates</button>
                      </div>
                    </div>
                  )}
              </>
            )}

            {step === 3 && (
              <>
                <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs font-semibold text-slate-600">Broadcast</dt><dd className="mt-1 break-words text-slate-900">{name.trim()}</dd></div>
                  <div><dt className="text-xs font-semibold text-slate-600">Audience</dt><dd className="mt-1 break-words text-slate-900">{audienceMode === "group" ? selectedGroup?.name : `${audienceSize.toLocaleString()} unique numbers`}</dd></div>
                  <div><dt className="text-xs font-semibold text-slate-600">Template{abEnabled ? " A" : ""}</dt><dd className="mt-1 break-words text-slate-900">{selectedTemplate?.name}</dd></div>
                  <div>
                    <dt className="text-xs font-semibold text-slate-600">{isRecurring ? "First run" : "Timing"}</dt>
                    <dd className="mt-1 text-slate-900">
                      {sendMode === "schedule" ? scheduleDate?.toLocaleString() : sendMode === "now" ? "Queue immediately" : "Save without sending"}
                      {isRecurring && <span className="block text-xs text-slate-600">{timeZone}</span>}
                    </dd>
                  </div>
                  {isRecurring && <div><dt className="text-xs font-semibold text-slate-600">Repeat</dt><dd className="mt-1 text-slate-900">{REPEAT_FREQUENCIES[frequency]} at the same local time · {totalRuns} total runs</dd></div>}
                  {abEnabled && <div><dt className="text-xs font-semibold text-slate-600">Template B and split</dt><dd className="mt-1 break-words text-slate-900">{selectedTemplateB?.name} · {allocationA}% A / {100 - allocationA}% B</dd></div>}
                </dl>
                {isRecurring && (
                  <>
                    <details className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-700">
                      <summary className="cursor-pointer font-semibold">Upcoming runs ({timeZone})</summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-5">
                        {scheduledRuns.map((run) => run && (
                          <li key={run.toISOString()}><time dateTime={run.toISOString()}>{formatScheduleTime(run)}</time></li>
                        ))}
                      </ol>
                    </details>
                    <p className="text-sm text-slate-600">{nextAudienceCheck} Stop future runs from Campaigns.</p>
                  </>
                )}
                {sendMode !== "draft" && (
                  <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                    <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 accent-[#5c52d6]" />
                    I reviewed the audience, message, and timing and confirm that these recipients agreed to receive WhatsApp messages.
                  </label>
                )}
                {sendMode !== "draft" && <p className="text-xs text-slate-600">Queueing or scheduling a broadcast does not confirm delivery. Check Campaigns for the results.</p>}
              </>
            )}
          </fieldset>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            {step > 0 ? <button type="button" disabled={busy || savedDraft} onClick={() => goToStep(step - 1)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Back</button>
              : <Link href={CAMPAIGNS_PATH} className="text-sm font-semibold text-slate-600 hover:underline">Cancel</Link>}
            <button type="button" disabled={!canContinue || busy || savedDraft} onClick={() => step < STEPS.length - 1 ? goToStep(step + 1) : void submit()}
              className="rounded-xl bg-[#5c52d6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4e45c4] disabled:cursor-not-allowed disabled:opacity-50">
              {step < STEPS.length - 1 ? `Continue to ${STEPS[step + 1].toLowerCase()}`
                : busy ? "Submitting…"
                  : sendMode === "now" ? "Queue broadcast" : isRecurring ? "Schedule recurring broadcast" : sendMode === "schedule" ? "Schedule broadcast" : "Save draft"}
            </button>
          </div>
        </section>

        {/* Phone preview */}
        <aside aria-label="Message preview" className="xl:sticky xl:top-4 xl:self-start">
          <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 shadow-sm">
            <div className="mb-2 text-center text-[10px] font-medium uppercase tracking-wide text-slate-400">
              {abEnabled ? (
                <span className="inline-flex rounded-lg border border-slate-200 bg-white p-1 normal-case tracking-normal">
                  {(["A", "B"] as const).map((variant) => (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => setPreviewVariant(variant)}
                      aria-pressed={previewVariant === variant}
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
                    <MessagePreviewBody body={previewTemplate.bodyText} values={previewVariant === "B" && abEnabled ? valuesB : valuesA} />
                    {previewTemplate.footerText && (
                      <div className="mt-1 text-[11px] text-slate-400">
                        {previewTemplate.footerText}
                      </div>
                    )}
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
