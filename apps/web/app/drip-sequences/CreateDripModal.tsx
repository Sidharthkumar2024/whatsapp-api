"use client";

import { type ChangeEvent, type FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Clock3, Tag, UserPlus } from "lucide-react";
import { api, ApiClientError } from "../../src/lib/api";

const TRIGGERS = [
  { value: "MANUAL", label: "Manual enrollment", detail: "Import a CSV after activation.", icon: Clock3 },
  { value: "CONTACT_CREATED", label: "Contact created", detail: "Start when a new contact is created or imported in Contacts.", icon: UserPlus },
  { value: "TAG_ADDED", label: "Tag added", detail: "Start when a contact is given the selected tag.", icon: Tag },
] as const;

const COUNTRY_CODES: Array<{ label: string; dial: string }> = [
  { label: "None (numbers already include country code)", dial: "" },
  { label: "India (+91)", dial: "91" },
  { label: "United States / Canada (+1)", dial: "1" },
  { label: "United Kingdom (+44)", dial: "44" },
  { label: "UAE (+971)", dial: "971" },
  { label: "Australia (+61)", dial: "61" },
  { label: "Nigeria (+234)", dial: "234" },
  { label: "Indonesia (+62)", dial: "62" },
];

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += c;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else if (c === '"') {
      quoted = true;
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function DripDialog({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      className="nx-surface m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto p-5 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/50 sm:p-6">
      <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

export function CreateDripModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<(typeof TRIGGERS)[number]["value"]>("MANUAL");
  const [triggerTag, setTriggerTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submitting = useRef(false);
  const canCreate = Boolean(name.trim()) && (trigger !== "TAG_ADDED" || Boolean(triggerTag.trim()));

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!canCreate || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setErr(null);
    try {
      const sequence = await api.post<{ id: string }>("/api/v1/drip-sequences", {
        name: name.trim(),
        trigger,
        ...(trigger === "TAG_ADDED" ? { triggerTag: triggerTag.trim() } : {}),
        steps: [],
      });
      onCreated(sequence.id);
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "The drip sequence could not be saved.");
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  return (
    <DripDialog title="Create drip sequence" busy={busy} onClose={onClose}>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Set up automatic WhatsApp follow-ups. For example, welcome a new lead when they join and send a reminder two days later. Choose how contacts join below, then add your messages and delays.</p>
      <form onSubmit={(event) => void create(event)}>
        {err && <p role="alert" className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        <fieldset disabled={busy} className="mt-4 space-y-3">
          <label className="block text-sm font-semibold text-[var(--nx-text)]">
            Sequence name
            <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} className="nx-workspace-field mt-1 h-10 w-full rounded-lg" />
          </label>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-[var(--nx-text)]">Start when</legend>
            {TRIGGERS.map(({ value, label, detail, icon: Icon }) => (
              <label key={value} className="flex cursor-pointer items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2.5 text-[var(--nx-text)] has-[:checked]:border-[var(--nx-control-selected-border)] has-[:checked]:bg-[var(--nx-control-selected)]">
                <input type="radio" name="sequence-trigger" value={value} checked={trigger === value} onChange={() => setTrigger(value)}
                  className="h-4 w-4 shrink-0 accent-[var(--ag-green-strong)]" />
                <Icon size={17} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
                <span className="text-sm font-semibold">{label}<span className="block text-xs font-normal text-[var(--nx-muted)]">{detail}</span></span>
              </label>
            ))}
          </fieldset>
          {trigger === "TAG_ADDED" && <label className="block text-sm font-semibold text-[var(--nx-text)]">
            Contact tag
            <input value={triggerTag} maxLength={80} onChange={(event) => setTriggerTag(event.target.value)} className="nx-workspace-field mt-1 h-10 w-full rounded-lg" />
          </label>}
        </fieldset>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="nx-workspace-button rounded-lg">Cancel</button>
          <button type="submit" disabled={!canCreate || busy} className="nx-workspace-button nx-workspace-button-primary rounded-lg">
            {busy ? "Saving…" : "Save draft and add steps"}
          </button>
        </div>
      </form>
    </DripDialog>
  );
}

export function EnrollDripModal({
  sequenceId,
  name,
  onClose,
  onEnrolled,
}: {
  sequenceId: string;
  name: string;
  onClose: () => void;
  onEnrolled: (result: { requested: number; enrolled: number }) => void;
}) {
  const [fileLoading, setFileLoading] = useState(false);
  const submitting = useRef(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState(0);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [phoneField, setPhoneField] = useState("");
  const [countryDial, setCountryDial] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setErr(null);
    setFileName(null);
    setHeaders([]);
    setRows([]);
    setPhoneField("");
    if (file.size > 4 * 1024 * 1024) {
      setErr("Choose a CSV under 4 MB.");
      return;
    }
    setFileLoading(true);
    try {
      const lines = (await file.text()).split(/\r?\n/).filter((line) => line.trim());
      if (lines.length < 2) {
        setErr("Add a phone-number column header and at least one contact to the CSV.");
        return;
      }
      const columns = splitCsvLine(lines[0]);
      setHeaders(columns);
      setRows(lines.slice(1).map(splitCsvLine));
      setFileName(file.name);
      setFileSize(file.size);
      setPhoneField(columns.find((header) => /phone|mobile|number|whatsapp|msisdn/i.test(header)) ?? "");
    } catch {
      setErr("The CSV could not be read. Try again.");
    } finally {
      setFileLoading(false);
    }
  }

  const numbers = useMemo(() => {
    const idx = headers.indexOf(phoneField);
    if (idx < 0) return [];
    const cc = countryDial.replace(/\D/g, "");
    const out: string[] = [];
    for (const r of rows) {
      const raw = (r[idx] ?? "").trim();
      if (!raw) continue;
      if (!/^\+?[\d\s().-]+$/.test(raw)) continue;
      const digits = raw.replace(/\D/g, "");
      const international = !raw.startsWith("+") && cc && digits.length <= 10 ? cc + digits : digits;
      if (international.length >= 7 && international.length <= 15) out.push(`+${international}`);
    }
    return out;
  }, [headers, rows, phoneField, countryDial]);

  const uniqueNumbers = [...new Set(numbers)];
  const canEnroll = !fileLoading && uniqueNumbers.length > 0 && uniqueNumbers.length <= 100_000;

  async function enroll(event: FormEvent) {
    event.preventDefault();
    if (!canEnroll || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setErr(null);
    try {
      onEnrolled(await api.post<{ requested: number; enrolled: number }>(`/api/v1/drip-sequences/${sequenceId}/enroll-numbers`, { numbers: uniqueNumbers }));
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Contacts could not be enrolled. Refresh enrollments before retrying.");
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  return (
    <DripDialog title="Enroll contacts" busy={busy} onClose={onClose}>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Enrolling contacts starts “{name}” for those contacts. Use a CSV of contacts who agreed to receive WhatsApp messages.</p>
      <form onSubmit={(event) => void enroll(event)}>
        {err && <p role="alert" className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        <fieldset disabled={busy} className="mt-4 space-y-3">
          <label className="block text-sm font-semibold text-[var(--nx-text)]">
            Contact CSV
            <input type="file" accept=".csv,text/csv,text/plain" onChange={(event) => void onFile(event)} disabled={fileLoading}
              className="nx-input mt-1 block h-auto py-1.5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[#0b8560] file:px-3 file:py-2 file:font-semibold file:text-white" />
          </label>
          <p className="text-xs text-[var(--nx-muted)]">Include a header row. Maximum file size is 4 MB.</p>
          {fileLoading && <p role="status" className="text-xs text-[var(--nx-muted)]">Reading contacts…</p>}
          {fileName && (
            <>
              <div className="flex flex-wrap gap-3">
                <label className="min-w-40 flex-1 text-xs font-medium text-[var(--nx-muted)]">
                  Country code
                  <select value={countryDial} onChange={(event) => setCountryDial(event.target.value)} className="nx-workspace-field mt-1 h-10 w-full rounded-lg nx-workspace-select min-h-10">
                    {COUNTRY_CODES.map((country) => <option key={country.label} value={country.dial}>{country.label}</option>)}
                  </select>
                </label>
                <label className="min-w-36 flex-1 text-xs font-medium text-[var(--nx-muted)]">
                  Phone-number column
                  <select value={phoneField} onChange={(event) => setPhoneField(event.target.value)} className="nx-workspace-field mt-1 h-10 w-full rounded-lg nx-workspace-select min-h-10">
                    <option value="">Select a column</option>
                    {headers.map((header, index) => <option key={index} value={header}>{header}</option>)}
                  </select>
                </label>
              </div>
              <p role="status" className="text-xs font-semibold text-[var(--nx-text)]">
                {fileName} · {(fileSize / 1024).toFixed(1)} KB · {uniqueNumbers.length.toLocaleString()} unique numbers
              </p>
              {uniqueNumbers.length > 100_000 && <p role="alert" className="text-xs text-red-700">Use at most 100,000 numbers per import.</p>}
            </>
          )}
        </fieldset>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="nx-workspace-button rounded-lg">Cancel</button>
          <button type="submit" disabled={!canEnroll || busy} className="nx-workspace-button nx-workspace-button-primary rounded-lg">
            {busy ? "Enrolling…" : "Enroll contacts"}
          </button>
        </div>
      </form>
    </DripDialog>
  );
}
