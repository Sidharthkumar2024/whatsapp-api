"use client";

// Security settings — two-factor authentication (Complete Planning PDF §28).
// Self-service enrolment for the TOTP backend (/api/v1/2fa): enable →
// scan/enter the secret in an authenticator app → confirm with a code →
// it's then required at login. English-first; localisation is a follow-up.

import { FormEvent, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { beginGoogleLink, getGoogleLoginAvailability } from "../../src/lib/googleLogin";

interface TwoFactorStatus {
  enabled: boolean;
  pending: boolean;
  method: "TOTP" | "EMAIL";
  recoveryCodesRemaining: number;
}

interface EnableResult extends TwoFactorStatus {
  recoveryCodes: string[];
}

interface ConnectedAccount {
  id: string;
  provider: string;
  email: string | null;
  name: string | null;
  linkedAt: string;
  requiresReconnect?: boolean;
}

interface LoginActivity {
  id: string;
  action: string;
  ipAddress: string | null;
  userAgent: string | null;
  at: string;
}

const ACTIVITY_LABELS: Record<string, string> = {
  LOGIN: "Signed in",
  LOGIN_FAILED: "Failed sign-in",
  LOGIN_THROTTLED: "Sign-in throttled",
  LOGOUT: "Signed out",
};

const GOOGLE_LINK_ERRORS: Record<string, string> = {
  google_disabled: "Google sign-in is currently unavailable.",
  google_denied: "Google connection was cancelled.",
  google_state: "The Google connection expired. Please try again.",
  google_unverified: "Your Google email address isn't verified.",
  google_domain: "Your Google account's domain isn't allowed here.",
  google_verification_failed: "Google could not verify the connection. Please try again.",
};

interface EnrollmentChallenge {
  secret: string;
  otpauthUrl: string;
}

export default function SecurityPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [challenge, setChallenge] = useState<EnrollmentChallenge | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailEnrolling, setEmailEnrolling] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [linkGoogle, setLinkGoogle] = useState(false);
  const [googlePassword, setGooglePassword] = useState("");
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [activity, setActivity] = useState<LoginActivity[]>([]);

  async function refresh() {
    try {
      setErr(null);
      setStatus(await api.get<TwoFactorStatus>("/api/v1/2fa/status"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load 2FA status.");
    }
  }

  async function loadAccounts() {
    try {
      setAccounts(await api.get<ConnectedAccount[]>("/api/v1/auth/connected-accounts"));
    } catch {
      // non-fatal — leave the list empty
    }
  }

  async function loadActivity() {
    try {
      setActivity(await api.get<LoginActivity[]>("/api/v1/auth/login-activity"));
    } catch {
      // non-fatal — leave the list empty
    }
  }

  async function disconnectAccount(id: string) {
    if (
      !window.confirm(
        "Disconnect this account? You can still sign in with your email and password.",
      )
    )
      return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.delete(`/api/v1/auth/connected-accounts/${id}`);
      await loadAccounts();
      setNotice("Account disconnected.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to disconnect account.");
    } finally {
      setBusy(false);
    }
  }

  async function connectGoogle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setGoogleError(null);
    setGoogleNotice(null);
    try {
      await beginGoogleLink(googlePassword);
      setGooglePassword("");
    } catch (e) {
      setGoogleError(e instanceof Error ? e.message : "Unable to connect Google.");
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    void refresh();
    void loadAccounts();
    void loadActivity();
    void getGoogleLoginAvailability("link").then((url) => setGoogleAvailable(Boolean(url))).catch(() => undefined);
  }, [user]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("google");
    if (!result) return;
    if (result === "connected") setGoogleNotice("Google is connected. You can use it the next time you sign in.");
    else if (GOOGLE_LINK_ERRORS[result]) setGoogleError(GOOGLE_LINK_ERRORS[result]);
    url.searchParams.delete("google");
    window.history.replaceState(null, "", url);
  }, []);

  async function beginEnroll() {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const data = await api.post<EnrollmentChallenge>("/api/v1/2fa/enroll", {});
      setChallenge(data);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to start enrolment.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnroll(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const next = await api.post<EnableResult>("/api/v1/2fa/enroll/confirm", { token: code.trim() });
      setStatus(next);
      setChallenge(null);
      setCode("");
      if (next.recoveryCodes?.length) setRecoveryCodes(next.recoveryCodes);
      setNotice("Two-factor authentication is now enabled.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Invalid verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function beginEmailEnroll() {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/2fa/enroll/email", {});
      setEmailEnrolling(true);
      setNotice("We emailed you a 6-digit code. Enter it below to finish.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to start email enrolment.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmEmailEnroll(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const next = await api.post<EnableResult>("/api/v1/2fa/enroll/email/confirm", {
        token: code.trim(),
      });
      setStatus(next);
      setEmailEnrolling(false);
      setCode("");
      if (next.recoveryCodes?.length) setRecoveryCodes(next.recoveryCodes);
      setNotice("Email two-factor authentication is now enabled.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Invalid verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function resendEmailCode() {
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/2fa/email/send-code", {});
      setNotice("A new code has been emailed.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to resend code.");
    } finally {
      setBusy(false);
    }
  }

  async function regenerateRecoveryCodes() {
    if (
      !window.confirm(
        "Generate a new set of recovery codes? Your existing codes will stop working.",
      )
    )
      return;
    setBusy(true);
    setErr(null);
    try {
      const data = await api.post<{ recoveryCodes: string[] }>(
        "/api/v1/2fa/recovery-codes/regenerate",
        {},
      );
      setRecoveryCodes(data.recoveryCodes);
      await refresh();
      setNotice("New recovery codes generated — save them now.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to regenerate recovery codes.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    // Email method: mail a fresh code first so the user has one to enter.
    if (status?.method === "EMAIL") {
      try {
        await api.post("/api/v1/2fa/email/send-code", {});
      } catch {
        // ignore — a previously emailed code may still be valid
      }
    }
    const token = window.prompt(
      status?.method === "EMAIL"
        ? "We emailed you a code. Enter it to disable two-factor authentication:"
        : "Enter a current 6-digit code to disable two-factor authentication:",
    );
    if (!token) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const next = await api.post<TwoFactorStatus>("/api/v1/2fa/disable", { token: token.trim() });
      setStatus(next);
      setNotice("Two-factor authentication has been disabled.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to disable two-factor.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Security</p>
        <h1 className="text-2xl font-semibold text-slate-950">Two-factor authentication</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Add a second step at login — using an authenticator app (Google Authenticator,
          Authy, 1Password) or a one-time code emailed to you.
        </p>
      </div>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <section className="max-w-xl rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-semibold text-slate-950">Status</div>
            <p className="mt-1 text-sm text-slate-500">
              {status?.enabled
                ? status.method === "EMAIL"
                  ? "Enabled — an emailed code is required at every login."
                  : "Enabled — an authenticator code is required at every login."
                : status?.pending
                  ? "Enrolment started but not yet confirmed."
                  : "Not enabled."}
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-bold ${
              status?.enabled
                ? "bg-emerald-50 text-emerald-700"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {status?.enabled ? "ON" : "OFF"}
          </span>
        </div>

        {recoveryCodes && (
          <div className="mt-5 rounded-md border border-amber-300 bg-amber-50 p-4">
            <div className="text-sm font-semibold text-amber-900">Save your recovery codes</div>
            <p className="mt-1 text-xs text-amber-800">
              Store these somewhere safe. Each works once if you lose access to your
              {status?.method === "EMAIL" ? " email" : " authenticator"}. They won&apos;t be
              shown again.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm text-slate-900">
              {recoveryCodes.map((c) => (
                <div
                  key={c}
                  className="rounded border border-amber-200 bg-white px-2 py-1 text-center tracking-widest"
                >
                  {c}
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(recoveryCodes.join("\n"));
                  setNotice("Recovery codes copied to clipboard.");
                }}
                className="rounded-md border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Copy all
              </button>
              <button
                type="button"
                onClick={() => setRecoveryCodes(null)}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                I&apos;ve saved them
              </button>
            </div>
          </div>
        )}

        {status?.enabled && !recoveryCodes && (
          <div className="mt-4 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="text-xs text-slate-600">
              {status.recoveryCodesRemaining} recovery code
              {status.recoveryCodesRemaining === 1 ? "" : "s"} remaining
            </span>
            <button
              type="button"
              onClick={() => void regenerateRecoveryCodes()}
              disabled={busy}
              className="text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50"
            >
              Regenerate
            </button>
          </div>
        )}

        {!status?.enabled && !challenge && !emailEnrolling && (
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void beginEnroll()}
              disabled={busy}
              className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Starting..." : "Use authenticator app"}
            </button>
            <button
              type="button"
              onClick={() => void beginEmailEnroll()}
              disabled={busy}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busy ? "Starting..." : "Use email code"}
            </button>
          </div>
        )}

        {status?.enabled && (
          <button
            type="button"
            onClick={() => void disable()}
            disabled={busy}
            className="mt-5 rounded-md border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            Disable two-factor
          </button>
        )}

        {challenge && (
          <div className="mt-5 border-t border-slate-100 pt-5">
            <div className="text-sm font-semibold text-slate-950">1. Add this secret to your app</div>
            <p className="mt-1 text-xs text-slate-500">
              Enter this key manually, or use the setup link below.
            </p>
            <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-sm tracking-widest text-slate-900 break-all">
              {challenge.secret}
            </div>
            <a
              href={challenge.otpauthUrl}
              className="mt-2 inline-block text-xs font-semibold text-emerald-700 underline break-all"
            >
              otpauth setup link
            </a>

            <form onSubmit={confirmEnroll} className="mt-4">
              <label className="block text-sm font-medium text-slate-700">
                2. Enter the 6-digit code
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  className="mt-1 w-40 rounded-md border border-slate-300 px-3 py-2 font-mono text-lg tracking-widest outline-none focus:border-slate-900"
                />
              </label>
              <div className="mt-4 flex gap-2">
                <button
                  type="submit"
                  disabled={busy || code.trim().length !== 6}
                  className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy ? "Verifying..." : "Confirm & enable"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChallenge(null);
                    setCode("");
                  }}
                  className="rounded-md border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {emailEnrolling && (
          <div className="mt-5 border-t border-slate-100 pt-5">
            <div className="text-sm font-semibold text-slate-950">Check your email</div>
            <p className="mt-1 text-xs text-slate-500">
              We sent a 6-digit code to {user.email}. Enter it below to enable email
              two-factor authentication.
            </p>
            <form onSubmit={confirmEmailEnroll} className="mt-4">
              <label className="block text-sm font-medium text-slate-700">
                Verification code
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  className="mt-1 w-40 rounded-md border border-slate-300 px-3 py-2 font-mono text-lg tracking-widest outline-none focus:border-slate-900"
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy || code.trim().length !== 6}
                  className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy ? "Verifying..." : "Confirm & enable"}
                </button>
                <button
                  type="button"
                  onClick={() => void resendEmailCode()}
                  disabled={busy}
                  className="rounded-md border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmailEnrolling(false);
                    setCode("");
                  }}
                  className="rounded-md border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
      </section>

      <section className="mt-6 max-w-xl rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <div className="font-semibold text-slate-950">Connected accounts</div>
        <p className="mt-1 text-sm text-slate-500">
          Single sign-on providers linked to your account.
        </p>
        {googleNotice && <p role="status" className="mt-3 text-sm text-emerald-800">{googleNotice}</p>}
        {googleError && <p role="alert" className="mt-3 text-sm text-red-700">{googleError}</p>}
        {accounts.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">No connected accounts.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {accounts.map((a) => (
              <li key={a.id} className="flex items-center justify-between py-3">
                <div>
                  <div className="text-sm font-medium capitalize text-slate-900">{a.provider}</div>
                  <div className="text-xs text-slate-500">
                    {a.email ?? "—"} · linked {new Date(a.linkedAt).toLocaleDateString()}
                    {a.requiresReconnect && " · Reconnect to enable sign-in"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void disconnectAccount(a.id)}
                  disabled={busy}
                  className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}
        {googleAvailable && !accounts.some((a) => a.provider === "google" && !a.requiresReconnect) && (
          linkGoogle ? (
            <form onSubmit={connectGoogle} className="mt-4 space-y-3">
              <p className="text-sm text-slate-600">Confirm your current password and choose the Google account that uses {user.email}.</p>
              <label htmlFor="google-current-password" className="block text-sm font-medium text-slate-700">Current password</label>
              <input
                id="google-current-password"
                type="password"
                autoComplete="current-password"
                value={googlePassword}
                onChange={(e) => setGooglePassword(e.target.value)}
                required
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex gap-3">
                <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  {busy ? "Opening Google…" : "Continue to Google"}
                </button>
                <button type="button" disabled={busy} onClick={() => { setLinkGoogle(false); setGooglePassword(""); }} className="text-sm text-slate-700">
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" disabled={busy} onClick={() => setLinkGoogle(true)} className="mt-4 rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Connect Google
            </button>
          )
        )}
      </section>

      {activity.length > 0 && (
        <section className="mt-6 max-w-xl rounded-md border border-slate-200 bg-white p-5 shadow-sm">
          <div className="font-semibold text-slate-950">Recent sign-in activity</div>
          <p className="mt-1 text-sm text-slate-500">
            Recent authentication events on your account. See something you don&apos;t
            recognize? Change your password and review your two-factor settings.
          </p>
          <ul className="mt-4 divide-y divide-slate-100">
            {activity.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">
                    {ACTIVITY_LABELS[a.action] ?? a.action}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {a.ipAddress ?? "unknown IP"}
                    {a.userAgent ? ` · ${a.userAgent}` : ""}
                  </div>
                </div>
                <time className="shrink-0 text-xs text-slate-400" dateTime={a.at}>
                  {new Date(a.at).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </DashboardShell>
  );
}
