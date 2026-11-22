"use client";

// Partner → White-label: send emails for you and your customers through your
// own mail server. Turning it on needs a successful test with the saved settings.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";

interface SmtpConfig {
  host: string; port: number; secure: boolean; username: string; fromEmail: string; fromName: string; enabled: boolean;
  hasPassword: boolean; passwordLast4: string | null; verifiedAt: string | null; lastTestedAt: string | null;
  lastError: string | null; lastFailedAt: string | null;
}
interface Form { host: string; port: number; secure: boolean; username: string; password: string; fromEmail: string; fromName: string; enabled: boolean }

const EMPTY: Form = { host: "", port: 587, secure: false, username: "", password: "", fromEmail: "", fromName: "", enabled: false };
const input = "nx-input mt-1 min-h-10";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

export function PartnerSmtpForm() {
  const [saved, setSaved] = useState<SmtpConfig | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [testTo, setTestTo] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const apply = useCallback((config: SmtpConfig | null) => {
    setSaved(config);
    setForm(config ? {
      host: config.host,
      port: config.port,
      secure: config.secure,
      username: config.username,
      password: "",
      fromEmail: config.fromEmail,
      fromName: config.fromName,
      enabled: config.enabled,
    } : EMPTY);
  }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const config = await api.get<SmtpConfig | null>("/api/v1/partner/whitelabel/smtp", { signal });
      if (signal?.aborted) return;
      apply(config);
      setLoaded(true);
    } catch {
      if (!signal?.aborted) setLoadError(true);
    }
  }, [apply]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!loaded || busy) return;
    setBusy("save"); setMsg(null);
    try {
      const c = await api.put<SmtpConfig>("/api/v1/partner/whitelabel/smtp", {
        ...form, password: form.password || undefined,
        enabled: form.enabled && !configurationChanged,
      });
      apply(c);
      setMsg({ ok: true, text: c.verifiedAt ? "Saved." : "Saved. Send a test email before enabling these settings." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to save." });
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    if (busy || configurationChanged || !testTo.trim()) return;
    setBusy("test"); setMsg(null);
    try {
      const r = await api.post<{ ok: boolean; error?: string; config: SmtpConfig }>("/api/v1/partner/whitelabel/smtp/test", { to: testTo });
      apply(r.config);
      setMsg(r.ok ? { ok: true, text: `Test email sent to ${testTo}. You can turn it on now.` } : { ok: false, text: `Test failed: ${r.error}` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to send the test." });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm("Remove your SMTP settings? Branded app sign-in emails require a verified and enabled server.")) return;
    setBusy("remove"); setMsg(null);
    try {
      await api.delete("/api/v1/partner/whitelabel/smtp");
      apply(null);
      setMsg({ ok: true, text: "Email server settings removed." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to remove." });
    } finally {
      setBusy(null);
    }
  }

  const configurationChanged = !saved || form.host !== saved.host || form.port !== saved.port ||
    form.secure !== saved.secure || form.username !== saved.username || Boolean(form.password) ||
    form.fromEmail !== saved.fromEmail || form.fromName !== saved.fromName;
  const state = !saved ? "Add and verify an SMTP server for branded email."
    : saved.enabled ? "On — emails for you and your customers go through your server."
    : saved.verifiedAt ? "Tested, but off." : "Saved, not tested yet.";

  return (
    <section id="partner-smtp" aria-labelledby="partner-smtp-heading" className="nx-surface mb-6 scroll-mt-4 p-4 sm:p-6">
      <h2 id="partner-smtp-heading" className="text-base font-semibold text-[var(--nx-text)]">Your own email server (SMTP)</h2>
      <p className="mt-0.5 text-xs text-[var(--nx-muted)]">
        Send sign-in, reminder and notification emails from your own address. Branded Android sign-in requires this server to be verified and enabled. Legacy portal email can use platform delivery if your server is unavailable.
      </p>
      {loaded && <p className="mt-2 mb-4 text-xs font-semibold text-[var(--nx-text)]">{state}</p>}
      {saved?.lastError && (
        <p role="alert" className="mb-4 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-warning-soft)] px-3 py-2 text-xs text-[var(--nx-text)]">
          Last problem{saved.lastFailedAt ? ` (${when(saved.lastFailedAt)})` : ""}: {saved.lastError}
        </p>
      )}
      {loadError ? (
        <div className="mt-4">
          <p role="alert" className="text-sm text-[var(--nx-text)]">Email server settings could not load.</p>
          <button type="button" onClick={() => { setLoadError(false); setLoaded(false); void load(); }} className="nx-button nx-button-secondary nx-header-action mt-2">Retry loading email server settings</button>
        </div>
      ) : !loaded ? <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">Loading email server settings…</p> : (
        <form onSubmit={save}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Server (host)
              <input required value={form.host} onChange={(e) => set("host", e.target.value)} placeholder="smtp.yourdomain.com" className={input} />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Port and security
              <select value={`${form.port}:${form.secure}`} onChange={(e) => { const [p, s] = e.target.value.split(":"); set("port", Number(p)); set("secure", s === "true"); }} className={input}>
                <option value="587:false">587 · STARTTLS (recommended)</option>
                <option value="465:true">465 · SSL/TLS</option>
                <option value="2525:false">2525 · STARTTLS</option>
                <option value="25:false">25 · STARTTLS</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Username
              <input required value={form.username} onChange={(e) => set("username", e.target.value)} autoComplete="off" className={input} />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Password
              <input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password"
                placeholder={saved?.hasPassword ? `Saved (ends ${saved.passwordLast4}) — leave blank to keep` : ""} className={input} />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">From email
              <input required type="email" value={form.fromEmail} onChange={(e) => set("fromEmail", e.target.value)} placeholder="hello@yourdomain.com" className={input} />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">From name
              <input required value={form.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder="Your brand" className={input} />
            </label>
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm text-[var(--nx-text)]">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} disabled={(!saved?.verifiedAt || configurationChanged) && !form.enabled} />
            Send emails through this server
            {!saved?.verifiedAt && <span className="text-xs text-[var(--nx-muted)]">(needs a successful test first)</span>}
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy !== null} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 font-semibold">
              {busy === "save" ? "Saving…" : "Save"}
            </button>
            {saved && (
              <button type="button" onClick={() => void remove()} disabled={busy !== null} className="nx-button nx-button-secondary nx-header-action">
                Remove
              </button>
            )}
          </div>
          {saved && (
            <div className="mt-5 flex flex-wrap items-end gap-2 border-t border-[var(--nx-border)] pt-4">
              <label className="block min-w-0 flex-1 text-xs font-semibold text-[var(--nx-muted)]">Send a test email to
                <input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourdomain.com" className={input} />
              </label>
              <button type="button" onClick={() => void test()} disabled={busy !== null || configurationChanged || !testTo.trim()} className="nx-button nx-button-secondary nx-header-action">
                {busy === "test" ? "Sending…" : "Send test"}
              </button>
            </div>
          )}
          {saved && configurationChanged && <p className="mt-2 text-xs text-[var(--nx-muted)]">Save your changes before sending a test email.</p>}
          {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-4 text-xs font-semibold ${msg.ok ? "text-[var(--ag-green-strong)]" : "text-[var(--nx-text)]"}`}>{msg.text}</p>}
        </form>
      )}
    </section>
  );
}
