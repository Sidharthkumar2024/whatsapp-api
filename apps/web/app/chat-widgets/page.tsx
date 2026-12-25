"use client";

// Chat Widgets — configure a floating WhatsApp button and copy the embed snippet
// to paste on any website. Opens wa.me with a prefilled message on click.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { GrowthNumberField } from "../../src/components/GrowthNumberField";
import { GrowthToolsNav } from "../../src/components/GrowthToolsNav";
import { api, ApiClientError, API_BASE } from "../../src/lib/api";
import { readableTextOn } from "@/lib/readableTextOn";

interface Widget {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  welcomeMessage: string | null;
  greetingDelay?: number;
  buttonShape?: "pill" | "circle";
  buttonLabel: string;
  color: string;
  position: string;
  enabled: boolean;
  askConsent: boolean;
  consentText: string | null;
}

type FormState = Omit<Widget, "id"> & { id?: string };

const BLANK: FormState = {
  name: "",
  phoneNumber: "",
  prefilledMessage: "",
  welcomeMessage: "",
  greetingDelay: 0,
  buttonShape: "pill",
  buttonLabel: "Chat with us",
  color: "#25D366",
  position: "right",
  enabled: true,
  askConsent: false,
  consentText: "",
};

function snippetFor(id: string): string {
  return `<script src="${API_BASE}/api/v1/chat-widgets/${id}/widget.js" async></script>`;
}

export default function ChatWidgetsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [widgets, setWidgets] = useState<Widget[]>([]);
  const [form, setForm] = useState<FormState | null>({ ...BLANK });
  const [previewOpen, setPreviewOpen] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      setWidgets(await api.get<Widget[]>("/api/v1/chat-widgets"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load chat widgets.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function patch(p: Partial<FormState>) {
    setForm((f) => (f ? { ...f, ...p } : f));
  }

  async function save() {
    if (!form) return;
    if (!form.name.trim() || !form.phoneNumber.trim()) {
      setErr("Name and WhatsApp number are required.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const payload = {
        name: form.name.trim(),
        phoneNumber: form.phoneNumber.trim(),
        prefilledMessage: form.prefilledMessage || undefined,
        welcomeMessage: form.welcomeMessage || undefined,
        greetingDelay: form.greetingDelay ?? 0,
        buttonShape: form.buttonShape ?? "pill",
        buttonLabel: form.buttonLabel || undefined,
        color: form.color,
        position: form.position as "right" | "left",
        enabled: form.enabled,
        askConsent: form.askConsent,
        consentText: form.consentText?.trim() || null,
      };
      const saved = form.id
        ? await api.patch<Widget>(`/api/v1/chat-widgets/${form.id}`, payload)
        : await api.post<Widget>("/api/v1/chat-widgets", payload);
      setForm(saved);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the widget.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this widget?")) return;
    try {
      await api.delete(`/api/v1/chat-widgets/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the widget.");
    }
  }

  function copy(id: string) {
    navigator.clipboard?.writeText(snippetFor(id)).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="nx-display text-2xl font-semibold text-[var(--nx-text)]">Growth tools</h1>
          <p className="max-w-2xl text-sm text-[var(--nx-muted)]">
            Add a floating WhatsApp button to your website. Visitors tap it to start a chat — a
            website lead-capture channel.
          </p>
        </div>
        {!form && (
          <button
            onClick={() => setForm({ ...BLANK })}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 shrink-0 rounded-xl px-4"
          >
            New widget
          </button>
        )}
      </header>
      <GrowthToolsNav active="/chat-widgets" />

      {err && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {form && (
        <div className="mb-6 grid gap-8 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          <div className="space-y-5">
            <h2 className="font-medium text-[var(--nx-text)]">{form.id ? "Edit widget" : "Customise"}</h2>
            <input
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="Widget name (internal)"
              className="nx-workspace-field block min-h-10 w-full"
            />
            <GrowthNumberField value={form.phoneNumber} onChange={(phoneNumber) => patch({ phoneNumber })} />
            <input
              value={form.buttonLabel}
              onChange={(e) => patch({ buttonLabel: e.target.value })}
              placeholder="Button label"
              className="nx-workspace-field block min-h-10 w-full"
            />
            <textarea
              value={form.prefilledMessage ?? ""}
              onChange={(e) => patch({ prefilledMessage: e.target.value })}
              placeholder="Prefilled message (opens in WhatsApp)"
              rows={2}
              className="nx-workspace-field block min-h-10 w-full"
            />
            <input
              value={form.welcomeMessage ?? ""}
              onChange={(e) => patch({ welcomeMessage: e.target.value })}
              placeholder="Tooltip / greeting (optional)"
              className="nx-workspace-field block min-h-10 w-full"
            />
            <div className="flex flex-wrap items-end gap-5">
              <label className="flex items-center gap-2 text-sm text-[var(--nx-muted)]">
                Color
                <input
                  type="color"
                  value={form.color}
                  onChange={(e) => patch({ color: e.target.value })}
                  className="h-8 w-12 rounded border border-slate-300"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--nx-muted)]">
                Position
                <select
                  value={form.position}
                  onChange={(e) => patch({ position: e.target.value })}
                  className="nx-workspace-field nx-workspace-select min-h-10"
                >
                  <option value="right">Bottom right</option>
                  <option value="left">Bottom left</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--nx-muted)]">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked })}
                  className="peer sr-only" role="switch"
                />
                <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" />
                Enabled
              </label>
            </div>
            <div className="rounded-xl border border-[var(--nx-border)] p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-[var(--nx-text)]">
                <input type="checkbox" checked={form.askConsent} onChange={(e) => patch({ askConsent: e.target.checked })} className="peer sr-only" role="switch" />
                <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" />
                Ask for consent
              </label>
              <p className="mt-1 text-xs text-[var(--nx-muted)]">
                Shows a tick box above the button. Visitors who tick it are recorded as opted in from your website when their chat arrives.
              </p>
              {form.askConsent && (
                <input value={form.consentText ?? ""} maxLength={120} placeholder="Send me updates on WhatsApp"
                  onChange={(e) => patch({ consentText: e.target.value })}
                  aria-label="Consent text" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm">Greeting pop-up
                <select className="nx-workspace-field nx-workspace-select min-h-10" value={form.greetingDelay ?? 0} onChange={(event) => patch({ greetingDelay: Number(event.target.value) })}>
                  <option value={0}>Off</option>
                  {[5, 15, 30].map(seconds => <option key={seconds} value={seconds}>After {seconds} seconds</option>)}
                </select>
              </label>
              <label className="grid gap-2 text-sm">Button style
                <select className="nx-workspace-field nx-workspace-select min-h-10" value={form.buttonShape ?? "pill"} onChange={(event) => patch({ buttonShape: event.target.value === "circle" ? "circle" : "pill" })}>
                  <option value="pill">WhatsApp icon and text</option>
                  <option value="circle">Round WhatsApp icon</option>
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={save}
                disabled={busy}
                className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
              >
                {form.id ? "Save changes" : "Create widget"}
              </button>
              <button onClick={() => setForm(null)} className="nx-workspace-button min-h-9">
                Cancel
              </button>
              {form.id && <button type="button" className="nx-workspace-button min-h-10" onClick={() => copy(form.id!)}>{copied === form.id ? "Copied" : "Copy embed code"}</button>}
            </div>
          </div>

          <div className="grid content-start gap-3">
          <div className="flex items-center justify-between gap-2 text-sm font-semibold text-[var(--nx-text)]">
            Preview
            <label className="flex items-center gap-2 font-normal"><input type="checkbox" checked={previewOpen} onChange={(event) => setPreviewOpen(event.target.checked)} className="peer sr-only" role="switch" /> <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" /> Open</label>
          </div>
          <div className="relative min-h-[320px] rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
            <div aria-hidden="true" className="space-y-2 p-4">
              <div className="h-2 w-2/3 rounded bg-[var(--nx-border)]" />
              <div className="h-2 w-4/5 rounded bg-[var(--nx-border)]" />
              <div className="h-2 w-1/2 rounded bg-[var(--nx-border)]" />
            </div>
            <div
              className={`absolute bottom-4 flex max-w-[calc(100%-2rem)] flex-col ${form.position === "left" ? "items-start" : "items-end"}`}
              style={{ [form.position === "left" ? "left" : "right"]: "16px" } as React.CSSProperties}
            >
              {previewOpen && (
                <div className="mb-2 w-56 max-w-full overflow-hidden rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-lg">
                  <div className="px-3 py-2 font-semibold" style={{ background: form.color, color: readableTextOn(form.color) }}>{form.name.trim() || "Your business"}</div>
                  <div className="space-y-3 p-3 text-sm text-[var(--nx-text)]">
                    <p>{form.welcomeMessage || "Hi! How can we help?"}</p>
                    {form.askConsent && <p className="text-xs text-[var(--nx-muted)]">□ {form.consentText || "Send me updates on WhatsApp"}</p>}
                    <span className="block rounded-full bg-[var(--nx-control-selected)] px-3 py-2 text-center text-xs font-semibold">Start chat on WhatsApp</span>
                  </div>
                </div>
              )}
              <span
                className={`inline-flex items-center justify-center gap-2 rounded-full text-sm font-semibold shadow-lg ${form.buttonShape === "circle" ? "size-12" : "px-4 py-3"}`}
                style={{ background: form.color, color: readableTextOn(form.color) }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.6.1-.2.2-.6.8-.8 1-.1.1-.3.2-.5 0-.7-.3-1.4-.6-2-1.3-.5-.5-.8-1-.9-1.2-.1-.2 0-.4.1-.5l.4-.4.2-.3v-.4c0-.1-.6-1.4-.8-1.9-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4 0-.6.3-.2.2-.8.8-.8 2s.8 2.3.9 2.4c.1.2 1.7 2.6 4 3.5 1.6.6 2 .5 2.4.5.5 0 1.4-.6 1.6-1.1.2-.5.2-1 .1-1.1z" />
                </svg>
                {form.buttonShape !== "circle" && (form.buttonLabel || "Chat with us")}
              </span>
            </div>
          </div>
          {/^[1-9]\d{4,14}$/.test(form.phoneNumber.replace(/\D/g, "")) && (
            <a
              className="nx-workspace-button w-fit"
              href={`https://wa.me/${form.phoneNumber.replace(/\D/g, "")}${form.prefilledMessage ? `?text=${encodeURIComponent(form.prefilledMessage)}` : ""}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Test chat link
            </a>
          )}
          </div>
        </div>
      )}

      <div className="space-y-4">
        {widgets.map((w) => (
          <div key={w.id} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-medium text-[var(--nx-text)]">
                  {w.name}{" "}
                  {!w.enabled && (
                    <span className="ml-1 rounded bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs text-[var(--nx-muted)]">
                      Disabled
                    </span>
                  )}
                </h3>
                <p className="text-sm text-[var(--nx-muted)]">wa.me/{w.phoneNumber}</p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button onClick={() => setForm({ ...w })} className="nx-workspace-button min-h-9">
                  Edit
                </button>
                <button onClick={() => remove(w.id)} className="nx-workspace-button nx-action-danger min-h-9">
                  Delete
                </button>
              </div>
            </div>
            <div className="mt-3">
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">Embed snippet</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded bg-slate-900 px-3 py-2 text-xs text-slate-100">
                  {snippetFor(w.id)}
                </code>
                <button
                  onClick={() => copy(w.id)}
                  className="shrink-0 nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
                >
                  {copied === w.id ? "Copied!" : "Copy"}
                </button>
              </div>
            </div>
          </div>
        ))}
        {widgets.length === 0 && !form && (
          <div className="rounded-lg border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-8 text-center text-sm text-[var(--nx-muted)]">
            No chat widgets yet. Create one and paste the snippet on your website.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
