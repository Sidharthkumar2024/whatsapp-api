"use client";

// "Create New Drip Campaign" modal (reference design): name + CSV contact
// upload + country code + phone-field mapping + allow-duplicates. On submit it
// creates an empty DRAFT campaign, bulk-enrolls the CSV's phone column, then
// hands the new id back so the caller can open the step builder.

import { ChangeEvent, useMemo, useState } from "react";
import { api, ApiClientError } from "../../src/lib/api";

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

export function CreateDripModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState(0);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [phoneField, setPhoneField] = useState("");
  const [countryDial, setCountryDial] = useState("");
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length === 0) {
        setErr("That CSV looks empty.");
        return;
      }
      const hdr = splitCsvLine(lines[0]);
      const body = lines.slice(1).map(splitCsvLine);
      setHeaders(hdr);
      setRows(body);
      setFileName(file.name);
      setFileSize(file.size);
      // Best-effort default: a header that looks like a phone column.
      const guess = hdr.find((h) => /phone|mobile|number|whatsapp|msisdn/i.test(h));
      if (guess) setPhoneField(guess);
    };
    reader.readAsText(file);
  }

  const numbers = useMemo(() => {
    const idx = headers.indexOf(phoneField);
    if (idx < 0) return [];
    const cc = countryDial.replace(/\D/g, "");
    const out: string[] = [];
    for (const r of rows) {
      const raw = (r[idx] ?? "").trim();
      if (!raw) continue;
      if (raw.startsWith("+")) {
        out.push(raw);
        continue;
      }
      const digits = raw.replace(/\D/g, "");
      if (!digits) continue;
      out.push(cc && digits.length <= 10 ? `+${cc}${digits}` : `+${digits}`);
    }
    return out;
  }, [headers, rows, phoneField, countryDial]);

  const canCreate = name.trim().length > 0 && Boolean(fileName) && Boolean(phoneField) && numbers.length > 0;

  async function create() {
    if (!canCreate) return;
    setBusy(true);
    setErr(null);
    try {
      const seq = await api.post<{ id: string }>("/api/v1/drip-sequences", {
        name: name.trim(),
        trigger: "MANUAL",
        steps: [],
      });
      await api.post(`/api/v1/drip-sequences/${seq.id}/enroll-numbers`, {
        numbers,
        allowDuplicates,
      });
      onCreated(seq.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to create campaign.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
        <h2 className="text-lg font-semibold text-slate-900">Create New Drip Campaign</h2>

        {err && (
          <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>
        )}

        <input
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          placeholder="Campaign Name"
          className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
        />

        <div className="mt-4">
          <span className="text-xs font-semibold text-slate-700">Upload Contact List (CSV)</span>
          {!fileName ? (
            <label className="mt-1 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center hover:bg-slate-50">
              <span className="text-2xl text-slate-400">⬆</span>
              <span className="mt-1 text-sm font-medium text-slate-700">Upload CSV File</span>
              <span className="text-[11px] text-slate-400">Drag &amp; drop or click to select · Max size: 23.84 MB</span>
              <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} className="hidden" />
            </label>
          ) : (
            <div className="mt-1 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-800">📄 {fileName}</div>
                <div className="text-[11px] text-slate-500">
                  {(fileSize / 1024).toFixed(2)} KB · {headers.length} columns · {numbers.length} valid numbers
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFileName(null);
                  setHeaders([]);
                  setRows([]);
                  setPhoneField("");
                }}
                className="rounded p-1 text-red-500 hover:bg-red-100"
                title="Remove"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {fileName && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-600">
              Country Code
              <select
                value={countryDial}
                onChange={(e) => setCountryDial(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.label} value={c.dial}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Select Phone Number Field
              <select
                value={phoneField}
                onChange={(e) => setPhoneField(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value="">Select…</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={allowDuplicates}
            onChange={(e) => setAllowDuplicates(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            Allow Duplicate Contacts
            <span className="block text-[11px] text-slate-400">
              If enabled, duplicate contacts will be included in this campaign.
            </span>
          </span>
        </label>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void create()}
            disabled={!canCreate || busy}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Creating…" : "Create Campaign"}
          </button>
        </div>
      </div>
    </div>
  );
}
