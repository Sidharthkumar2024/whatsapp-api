"use client";

// Partner → White-label: send emails for you and your customers through your
// own mail server. Turning it on needs a successful test with the saved settings.

import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";

interface SmtpConfig {
  host: string; port: number; secure: boolean; username: string; fromEmail: string; fromName: string; enabled: boolean;
  hasPassword: boolean; passwordLast4: string | null; verifiedAt: string | null; lastTestedAt: string | null;
  lastError: string | null; lastFailedAt: string | null;
}
interface Form { host: string; port: number; secure: boolean; username: string; password: string; fromEmail: string; fromName: string; enabled: boolean }

const EMPTY: Form = { host: "", port: 587, secure: false, username: "", password: "", fromEmail: "", fromName: "", enabled: false };
const input = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

export function PartnerSmtpForm() {
  const [saved, setSaved] = useState<SmtpConfig | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [testTo, setTestTo] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  const apply = (c: SmtpConfig | null) => {
    setSaved(c);
    setForm(c ? { host: c.host, port: c.port, secure: c.secure, username: c.username, password: "", fromEmail: c.fromEmail, fromName: c.fromName, enabled: c.enabled } : EMPTY);
  };

  useEffect(() => {
    api.get<SmtpConfig | null>("/api/v1/partner/whitelabel/smtp").then(apply).catch(() => undefined).finally(() => setLoaded(true));
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy("save"); setMsg(null);
    try {
      const c = await api.put<SmtpConfig>("/api/v1/partner/whitelabel/smtp", { ...form, password: form.password || undefined });
      apply(c);
      setMsg({ ok: true, text: c.verifiedAt ? "Saved." : "Saved. Send a test email to check it, then turn it on." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to save." });
    } finally {
      setBusy(null);
    }
  }

  async function test() {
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
    if (!window.confirm("Remove your SMTP settings? Emails go back to being sent by the platform.")) return;
    setBusy("remove"); setMsg(null);
    try {
      await api.delete("/api/v1/partner/whitelabel/smtp");
      apply(null);
      setMsg({ ok: true, text: "Removed. Emails are sent by the platform again." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiClientError ? err.message : "Unable to remove." });
    } finally {
      setBusy(null);
    }
  }

  const state = !saved ? "Not set up — emails are sent by the platform."
    : saved.enabled ? "On — emails for you and your customers go through your server."
    : saved.verifiedAt ? "Tested, but off." : "Saved, not tested yet.";

  return (
    <section aria-labelledby="partner-smtp-heading" className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md">
      <h2 id="partner-smtp-heading" className="text-base font-bold text-white">Your own email server (SMTP)</h2>
      <p className="mt-0.5 text-xs text-slate-400">
        Send sign-in, reminder and notification emails from your own address. If your server ever fails, the platform sends the email instead so nothing is lost.
      </p>
      <p className="mt-2 mb-4 text-xs font-semibold text-slate-300">{state}</p>
      {saved?.lastError && (
        <p role="alert" className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          Last problem{saved.lastFailedAt ? ` (${when(saved.lastFailedAt)})` : ""}: {saved.lastError}
        </p>
      )}
      {!loaded ? <p className="text-sm text-slate-400">Loading…</p> : (
        <form onSubmit={save}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-400">Server (host)
              <input required value={form.host} onChange={(e) => set("host", e.target.value)} placeholder="smtp.yourdomain.com" className={input} />
            </label>
            <label className="block text-xs font-semibold text-slate-400">Port and security
              <select value={`${form.port}:${form.secure}`} onChange={(e) => { const [p, s] = e.target.value.split(":"); set("port", Number(p)); set("secure", s === "true"); }} className={input}>
                <option value="587:false">587 · STARTTLS (recommended)</option>
                <option value="465:true">465 · SSL/TLS</option>
                <option value="2525:false">2525 · STARTTLS</option>
                <option value="25:false">25 · STARTTLS</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-400">Username
              <input required value={form.username} onChange={(e) => set("username", e.target.value)} autoComplete="off" className={input} />
            </label>
            <label className="block text-xs font-semibold text-slate-400">Password
              <input type="password" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password"
                placeholder={saved?.hasPassword ? `Saved (ends ${saved.passwordLast4}) — leave blank to keep` : ""} className={input} />
            </label>
            <label className="block text-xs font-semibold text-slate-400">From email
              <input required type="email" value={form.fromEmail} onChange={(e) => set("fromEmail", e.target.value)} placeholder="hello@yourdomain.com" className={input} />
            </label>
            <label className="block text-xs font-semibold text-slate-400">From name
              <input required value={form.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder="Your brand" className={input} />
            </label>
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} disabled={!saved?.verifiedAt && !form.enabled} />
            Send emails through this server
            {!saved?.verifiedAt && <span className="text-xs text-slate-500">(needs a successful test first)</span>}
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy !== null} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">
              {busy === "save" ? "Saving…" : "Save"}
            </button>
            {saved && (
              <button type="button" onClick={() => void remove()} disabled={busy !== null} className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-300 disabled:opacity-60">
                Remove
              </button>
            )}
          </div>
          {saved && (
            <div className="mt-5 flex flex-wrap items-end gap-2 border-t border-slate-800 pt-4">
              <label className="block min-w-[220px] flex-1 text-xs font-semibold text-slate-400">Send a test email to
                <input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@yourdomain.com" className={input} />
              </label>
              <button type="button" onClick={() => void test()} disabled={busy !== null || !testTo} className="rounded-lg border border-emerald-600 px-4 py-2 text-sm font-semibold text-emerald-300 disabled:opacity-60">
                {busy === "test" ? "Sending…" : "Send test"}
              </button>
            </div>
          )}
          {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-4 text-xs font-semibold ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</p>}
        </form>
      )}
    </section>
  );
}
