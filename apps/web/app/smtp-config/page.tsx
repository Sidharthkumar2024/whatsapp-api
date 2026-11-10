"use client";

// SuperAdmin — Email / SMTP platform configuration. Stores the platform SMTP
// server used for transactional + 2FA email. The password is write-only: GET
// returns last4 only; leave the field blank to keep the stored password.
// Backed by GET/PUT /api/v1/admin/smtp-config + POST /test.

import { FormEvent, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations } from "../../src/lib/platformNavigation";

interface SafeSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromEmail: string;
  fromName: string;
  otpSubject: string;
  otpTemplate: string;
  enabled: boolean;
  hasPassword: boolean;
  passwordLast4: string | null;
}

export default function SmtpConfigPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [host, setHost] = useState("");
  const [port, setPort] = useState(587);
  const [secure, setSecure] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [fromName, setFromName] = useState("NexaFlow AI");
  const [otpSubject, setOtpSubject] = useState("");
  const [otpTemplate, setOtpTemplate] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [passwordLast4, setPasswordLast4] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const canConfigure = canEditPlatformOperations(user?.platformRole);
  const canEdit = canConfigure && loaded && !busy && !testBusy;

  function apply(c: SafeSmtpConfig) {
    setHost(c.host);
    setPort(c.port);
    setSecure(c.secure);
    setUsername(c.username);
    setFromEmail(c.fromEmail);
    setFromName(c.fromName);
    setOtpSubject(c.otpSubject);
    setOtpTemplate(c.otpTemplate);
    setEnabled(c.enabled);
    setHasPassword(c.hasPassword);
    setPasswordLast4(c.passwordLast4);
  }

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        apply(await api.get<SafeSmtpConfig>("/api/v1/admin/smtp-config"));
        setLoaded(true);
      } catch (e) {
        setErr(
          e instanceof ApiClientError
            ? e.message
            : "Unable to load SMTP configuration (Super Admin only).",
        );
      }
    })();
  }, [user]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        host: host.trim(),
        port: Number(port),
        secure,
        username: username.trim(),
        fromEmail: fromEmail.trim(),
        fromName: fromName.trim(),
        otpSubject: otpSubject.trim(),
        otpTemplate: otpTemplate,
        enabled,
      };
      if (password.trim()) body.password = password.trim();
      const c = await api.put<SafeSmtpConfig>("/api/v1/admin/smtp-config", body);
      setPassword("");
      apply(c);
      setNotice("SMTP configuration saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save SMTP configuration.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    if (!canEdit || !testTo.trim()) return;
    setTestBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/admin/smtp-config/test", { to: testTo.trim() });
      setNotice(`Test email sent to ${testTo.trim()}.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Test send failed.");
    } finally {
      setTestBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  const inputCls = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-slate-950">Email / SMTP</h1>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Platform Configuration
            </span>
          </div>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            The SMTP server used for transactional and two-factor (email OTP) mail.
            When enabled, it overrides environment defaults.
          </p>
        </div>
      </div>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>}
      {notice && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {!canConfigure && <p className="mb-4 text-sm text-slate-600">Your platform role can view this configuration.</p>}
      <form onSubmit={save} className="rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <fieldset disabled={!canEdit} className="min-w-0">
        <div className="rounded-md border border-slate-200 p-4">
          <p className="text-sm font-semibold text-slate-800">Status</p>
          <div className="mt-2 flex items-center gap-6">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="status" checked={enabled} onChange={() => setEnabled(true)} /> Enable
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="status" checked={!enabled} onChange={() => setEnabled(false)} /> Disable
            </label>
          </div>
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            SMTP host
            <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.yourprovider.com" className={inputCls} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Port
              <input type="number" min={1} max={65535} value={port} onChange={(e) => setPort(Number(e.target.value))} className={inputCls} />
            </label>
            <label className="mt-6 inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={secure} onChange={(e) => setSecure(e.target.checked)} /> SSL/TLS (465)
            </label>
          </div>
          <label className="block text-sm font-medium text-slate-700">
            Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={hasPassword ? `•••• ${passwordLast4 ?? ""} (leave blank to keep)` : "Enter SMTP password"}
              className={inputCls}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            From email
            <input value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} placeholder="noreply@yourdomain.com" className={inputCls} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            From name
            <input value={fromName} onChange={(e) => setFromName(e.target.value)} className={inputCls} />
          </label>
        </div>

        <div className="mt-6 rounded-md border border-slate-200 p-4">
          <p className="text-sm font-semibold text-slate-800">2FA email OTP template</p>
          <p className="mt-1 text-xs text-slate-500">
            Sent for email-based two-factor codes. Placeholders:{" "}
            <code className="rounded bg-slate-100 px-1">{"{{code}}"}</code>{" "}
            <code className="rounded bg-slate-100 px-1">{"{{minutes}}"}</code>{" "}
            <code className="rounded bg-slate-100 px-1">{"{{appName}}"}</code>. HTML is allowed.
          </p>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Subject
            <input value={otpSubject} onChange={(e) => setOtpSubject(e.target.value)} className={inputCls} />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Body
            <textarea
              rows={5}
              value={otpTemplate}
              onChange={(e) => setOtpTemplate(e.target.value)}
              placeholder="Your verification code is {{code}}. It expires in {{minutes}} minutes."
              className={`${inputCls} font-mono`}
            />
          </label>
        </div>

        <div className="mt-6 flex items-center justify-end">
          <button type="submit" className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? "Saving..." : "Save configuration"}
          </button>
        </div>
        </fieldset>
      </form>

      <div className="mt-6 rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-sm font-semibold text-slate-800">Send a test email</p>
        <p className="mt-1 text-xs text-slate-500">
          Uses the saved credentials (even while disabled) to verify the connection.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="email"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            disabled={!canEdit}
            placeholder="you@example.com"
            className="w-72 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => void sendTest()}
            disabled={!canEdit || !testTo.trim()}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            {testBusy ? "Sending..." : "Send test"}
          </button>
        </div>
      </div>
    </DashboardShell>
  );
}
