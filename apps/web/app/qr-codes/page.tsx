"use client";

// Marketing → QR Codes. Click-to-WhatsApp QR codes: each encodes a wa.me deep
// link (phone + prefilled text). The QR SVG is rendered server-side.

import { Download } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { GrowthNumberField } from "../../src/components/GrowthNumberField";
import { GrowthToolsNav } from "../../src/components/GrowthToolsNav";
import { api, ApiClientError } from "../../src/lib/api";

interface QrCode {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  scanCount: number;
  waUrl: string;
  svg: string;
}

const EMPTY = { name: "", phoneNumber: "", prefilledMessage: "", optIn: false, optInRef: "" };

// Opt-in codes add "#optin-<ref>" to the message. When that message arrives the
// contact is recorded as opted in from this code.
const OPT_IN_MARK = /\s*#optin(?:-([a-z0-9_-]{1,40}))?\s*$/i;
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
function splitOptIn(message: string | null) {
  const m = (message ?? "").match(OPT_IN_MARK);
  return m ? { text: (message ?? "").replace(OPT_IN_MARK, ""), optIn: true, ref: m[1] ?? "" } : { text: message ?? "", optIn: false, ref: "" };
}

function downloadFile(name: string, blob: Blob, extension: "svg" | "png") {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "qr-code"}.${extension}`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function qrPng(svg: string, size: number): Promise<Blob> {
  const source = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size, size);
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, size, size);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Image export failed.")), "image/png"));
  } finally {
    URL.revokeObjectURL(source);
  }
}

export default function QrCodesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<QrCode[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [pngSize, setPngSize] = useState(512);
  const [draftQr, setDraftQr] = useState<{ url: string; svg: string } | null>(null);
  const [feedback, setFeedback] = useState("");
  const phoneNumber = form.phoneNumber.replace(/\D/g, "");
  const message = form.optIn
    ? `${form.prefilledMessage.trim()} #optin-${slug(form.optInRef || form.name) || "qr"}`.trim()
    : form.prefilledMessage.trim();
  const previewUrl = /^[1-9]\d{4,14}$/.test(phoneNumber)
    ? `https://wa.me/${phoneNumber}${message ? `?text=${encodeURIComponent(message)}` : ""}` : null;

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("WhatsApp link copied.");
    } catch {
      setFeedback("Copy failed. You can select the link and copy it manually.");
    }
  }

  async function downloadPng(q: QrCode) {
    try {
      downloadFile(q.name, await qrPng(q.svg, pngSize), "png");
    } catch {
      setFeedback("PNG export failed. You can still download the SVG.");
    }
  }

  async function previewQr() {
    if (!previewUrl) return;
    setErr(null);
    try {
      const { svg } = await api.post<{ svg: string }>("/api/v1/qr-codes/preview", { phoneNumber, prefilledMessage: message });
      setDraftQr({ url: previewUrl, svg });
    } catch {
      setErr("Unable to generate the QR preview.");
    }
  }

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<QrCode[]>("/api/v1/qr-codes"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load QR codes.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function reset() {
    setShowForm(false);
    setDraftQr(null);
    setEditingId(null);
    setForm(EMPTY);
  }

  function startEdit(q: QrCode) {
    setEditingId(q.id);
    setDraftQr({ url: q.waUrl, svg: q.svg });
    const parts = splitOptIn(q.prefilledMessage);
    setForm({
      name: q.name,
      phoneNumber: q.phoneNumber,
      prefilledMessage: parts.text,
      optIn: parts.optIn,
      optInRef: parts.ref,
    });
    setShowForm(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        phoneNumber: form.phoneNumber,
        prefilledMessage: message || undefined,
      };
      if (editingId) await api.patch(`/api/v1/qr-codes/${editingId}`, { ...payload, prefilledMessage: message || null });
      else await api.post("/api/v1/qr-codes", payload);
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the QR code.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this QR code?")) return;
    try {
      await api.delete(`/api/v1/qr-codes/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the QR code.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="nx-display text-2xl font-semibold text-[var(--nx-text)]">Growth tools</h1>
          <p className="max-w-2xl text-sm text-[var(--nx-muted)]">
            Generate click-to-WhatsApp QR codes — scanning opens a chat with your number and a
            prefilled message.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="nx-workspace-button nx-workspace-button-primary min-h-10 shrink-0 rounded-xl px-4"
        >
          {showForm ? "Cancel" : "Create QR code"}
        </button>
      </header>
      <GrowthToolsNav active="/qr-codes" />
      {feedback && <p role="status" className="mb-3 text-sm text-[var(--nx-muted)]">{feedback}</p>}

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 grid items-start gap-6 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-4">
          <h2 className="text-lg font-semibold text-[var(--nx-text)]">{editingId ? "Edit QR code" : "Create QR code"}</h2>
          <div>
            <label className="block text-sm font-medium text-[var(--nx-text)]">Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Menu QR, Storefront poster"
              className="nx-workspace-field mt-1.5 block min-h-11 w-full"
            />
          </div>
          <GrowthNumberField value={form.phoneNumber} onChange={(value) => setForm((current) => ({ ...current, phoneNumber: value }))} />
          <div>
            <label className="block text-sm font-medium text-[var(--nx-text)]">Prefilled message (optional)</label>
            <input
              value={form.prefilledMessage}
              onChange={(e) => setForm((f) => ({ ...f, prefilledMessage: e.target.value }))}
              placeholder="e.g. Hi! I'd like to see the menu"
              className="nx-workspace-field mt-1.5 block min-h-11 w-full"
            />
          </div>
          <div className="rounded-md border border-[var(--nx-border)] p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-[var(--nx-text)]">
              <input type="checkbox" className="size-5 shrink-0 accent-emerald-600" checked={form.optIn} onChange={(e) => setForm((f) => ({ ...f, optIn: e.target.checked }))} />
              Record opt-in from this code
            </label>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">
              Adds a short code to the message. When someone sends it, they are recorded as opted in from this QR, and any “Opt-in” chatbot starts.
            </p>
            {form.optIn && (
              <label className="mt-2 block text-xs text-[var(--nx-muted)]">Reference (shows in reports)
                <input value={form.optInRef} maxLength={40} placeholder={slug(form.name) || "poster"}
                  onChange={(e) => setForm((f) => ({ ...f, optInRef: e.target.value }))}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
              </label>
            )}
          </div>
          <div>
            <button
              type="submit"
              disabled={busy}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
            >
              {busy ? "Saving…" : editingId ? "Update" : "Create"}
            </button>
          </div>
          </div>
          {previewUrl && <section aria-label="Click-to-chat preview" className="grid min-w-0 gap-4 rounded-xl bg-[var(--nx-surface-raised)] p-4">
            <h3 className="font-semibold text-[var(--nx-text)]">Link and QR preview</h3>
            <label className="grid min-w-0 gap-1 text-sm">WhatsApp link<input readOnly value={previewUrl} className="nx-workspace-field" /></label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="nx-workspace-button" onClick={() => void copyLink(previewUrl)}>Copy preview link</button>
              <button type="button" className="nx-workspace-button" onClick={() => void previewQr()}>Preview QR code</button>
              <a className="nx-workspace-button" href={previewUrl} target="_blank" rel="noopener noreferrer">Open link</a>
            </div>
            {draftQr?.url === previewUrl && <div className="grid justify-items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="rounded-lg bg-white p-2" alt="WhatsApp QR preview" width={224} height={224} src={`data:image/svg+xml,${encodeURIComponent(draftQr.svg)}`} />
              <div className="flex flex-wrap items-end justify-center gap-3">
              <label className="grid gap-1.5 text-sm font-medium">Preview PNG size
                <select value={pngSize} onChange={(event) => setPngSize(Number(event.target.value))} className="nx-workspace-field nx-workspace-select min-h-10">
                  {[256, 512, 1024].map(size => <option key={size} value={size}>{size} × {size}</option>)}
                </select>
              </label>
              <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10" onClick={() => void downloadPng({ ...form, id: "", scanCount: 0, waUrl: previewUrl, svg: draftQr.svg })}><Download size={16} aria-hidden="true" /> Download preview PNG</button>
              </div>
            </div>}
          </section>}
        </form>
      )}

      <div hidden={showForm} className={showForm ? undefined : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
        {items.map((q) => (
          <div key={q.id} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <div
              className="mx-auto size-40 rounded-lg bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: q.svg }}
            />
            <h3 className="mt-3 font-medium text-[var(--nx-text)]">{q.name}</h3>
            <p className="text-xs text-[var(--nx-muted)]">{q.phoneNumber}</p>
            {q.prefilledMessage && (
              <p className="mt-1 line-clamp-2 text-xs text-[var(--nx-muted)]">“{q.prefilledMessage}”</p>
            )}
            <p className="mt-1 text-xs text-[var(--nx-muted)]">{q.scanCount} scans</p>
            <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-[var(--nx-surface-raised)] p-3">
              <label className="grid gap-1 text-xs font-medium">PNG size
                <select value={pngSize} onChange={(event) => setPngSize(Number(event.target.value))} className="nx-workspace-field nx-workspace-select min-h-10">
                  {[256, 512, 1024].map(size => <option key={size} value={size}>{size} × {size}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => void downloadPng(q)} className="nx-workspace-button nx-workspace-button-primary min-h-10"><Download size={16} aria-hidden="true" /> Download PNG</button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
              <a href={q.waUrl} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-9">
                Open link
              </a>
              <button type="button" onClick={() => void copyLink(q.waUrl)} className="nx-workspace-button min-h-9">Copy link</button>
              <button type="button" onClick={() => downloadFile(q.name, new Blob([q.svg], { type: "image/svg+xml" }), "svg")} className="nx-workspace-button min-h-9">Download SVG</button>
              <button onClick={() => startEdit(q)} className="nx-workspace-button min-h-9">
                Edit
              </button>
              <button onClick={() => remove(q.id)} className="nx-workspace-button nx-action-danger min-h-9">
                Delete
              </button>
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-8 text-center text-sm text-[var(--nx-muted)]">
            No QR codes yet. Create one to put a scannable WhatsApp link on posters, packaging, or your
            storefront.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
