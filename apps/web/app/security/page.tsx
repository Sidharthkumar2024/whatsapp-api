"use client";

// Security settings — two-factor authentication (Complete Planning PDF §28).
// Self-service enrolment for the TOTP backend (/api/v1/2fa): enable →
// scan/enter the secret in an authenticator app → confirm with a code →
// it's then required at login. English-first; localisation is a follow-up.

import { FormEvent, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { GoogleAuthIcon } from "../(auth)/GoogleAuthIcon";
import { PasskeysPanel } from "./PasskeysPanel";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { beginGoogleLink, getGoogleLoginAvailability } from "../../src/lib/googleLogin";
import { reportConnected } from "../../src/lib/saveSignal";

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

// Recent sign-ins and trusted devices (ADR-079).
interface LoginActivity {
  id: string;
  ok: boolean;
  method: string;
  reason: string | null;
  browser: string | null;
  os: string | null;
  city: string | null;
  country: string | null;
  ip: string | null;
  createdAt: string;
}

interface TrustedDevice {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

const METHOD_LABELS: Record<string, string> = {
  password: "Password",
  password_2fa: "Password and code",
  trusted_device: "Password on a trusted device",
  google: "Google",
  google_2fa: "Google and code",
  passkey: "Passkey",
};

function activityTitle(a: LoginActivity) {
  if (a.ok) return `Signed in · ${METHOD_LABELS[a.method] ?? a.method}`;
  return a.reason === "two_factor" ? "Failed sign-in · wrong code" : "Failed sign-in · wrong password";
}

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
  qrCodeDataUrl?: string | null;
}

const securityLink = "nx-workspace-button min-h-10 gap-2 px-3 font-semibold";
const destructiveAction = `${securityLink} nx-action-danger`;
const codeField = "nx-workspace-field mt-2 block min-h-11 w-44 max-w-full py-2 font-mono text-lg tracking-widest";

export default function SecurityPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [challenge, setChallenge] = useState<EnrollmentChallenge | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailEnrolling, setEmailEnrolling] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryFeedback, setRecoveryFeedback] = useState<{ copied: boolean; text: string } | null>(null);
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [googleAvailable, setGoogleAvailable] = useState<boolean | null>(null);
  const [linkGoogle, setLinkGoogle] = useState(false);
  const [googlePassword, setGooglePassword] = useState("");
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [activity, setActivity] = useState<LoginActivity[]>([]);
  const [devices, setDevices] = useState<TrustedDevice[]>([]);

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
      const [events, trusted] = await Promise.all([
        api.get<LoginActivity[]>("/api/v1/security/sign-ins?limit=30"),
        api.get<TrustedDevice[]>("/api/v1/security/trusted-devices"),
      ]);
      setActivity(events);
      setDevices(trusted);
    } catch {
      // non-fatal — leave the lists empty
    }
  }

  async function removeDevice(id: string | null) {
    if (id === null && !window.confirm("Stop trusting all devices? Each will ask for a code at the next sign-in.")) return;
    setErr(null);
    try {
      await api.delete(id ? `/api/v1/security/trusted-devices/${id}` : "/api/v1/security/trusted-devices");
      setNotice(id ? "Device removed. It will ask for a code at the next sign-in." : "All trusted devices removed.");
      await loadActivity();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Unable to remove the device.");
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
    void getGoogleLoginAvailability("link").then((url) => setGoogleAvailable(Boolean(url))).catch(() => setGoogleAvailable(false));
  }, [user]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("google");
    if (!result) return;
    if (result === "connected") {
      setGoogleNotice("Google is connected. You can use it the next time you sign in.");
      reportConnected("Google", "You can use it the next time you sign in.");
    }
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

  async function beginDisable() {
    setCode("");
    setErr(null);
    setNotice(null);
    setDisabling(true);
    if (status?.method === "EMAIL") {
      setBusy(true);
      try {
        await api.post("/api/v1/2fa/email/send-code", {});
        setNotice("We emailed you a code to turn off two-factor authentication.");
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to send a new code. You can use an unexpired code or a recovery code.");
      } finally {
        setBusy(false);
      }
    }
  }

  async function disable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const next = await api.post<TwoFactorStatus>("/api/v1/2fa/disable", { token: code.trim() });
      setStatus(next);
      setDisabling(false);
      setCode("");
      setRecoveryCodes(null);
      setRecoveryFeedback(null);
      setNotice("Two-factor authentication has been disabled.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to disable two-factor.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Security</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">
          Manage how you sign in and review activity on your Nexadly account.
        </p>
      </div>

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {err}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <section id="connected-accounts" aria-labelledby="connected-accounts-heading" className="nx-surface mb-6 w-full scroll-mt-24 border-[var(--nx-border)] p-4 sm:p-7">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] [&_svg]:size-6">
            <GoogleAuthIcon />
          </span>
          <div className="min-w-0">
            <h2 id="connected-accounts-heading" className="text-xl font-semibold text-[var(--nx-text)]">Google sign-in</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Connect Google to use it the next time you sign in.</p>
          </div>
        </div>
        {googleNotice && <p role="status" className="mt-3 text-sm text-emerald-800 dark:text-emerald-300">{googleNotice}</p>}
        {googleError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{googleError}</p>}
        {accounts.length > 0 && (
          <ul className="mt-4 divide-y divide-[var(--nx-border)]">
            {accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium capitalize text-[var(--nx-text)]">{a.provider === "google" && <GoogleAuthIcon />}{a.provider}</div>
                  <div className="break-words text-sm text-[var(--nx-muted)]">
                    {a.email ?? "—"} · linked {new Date(a.linkedAt).toLocaleDateString()}
                    {a.requiresReconnect && " · Reconnect to enable sign-in"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void disconnectAccount(a.id)}
                  disabled={busy}
                  className="nx-workspace-button nx-action-danger min-h-10"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}
        {!accounts.some((a) => a.provider === "google" && !a.requiresReconnect) && (
          googleAvailable === null ? <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Checking Google sign-in availability…</p>
            : !googleAvailable ? <p className="mt-3 text-sm text-[var(--nx-muted)]">Google sign-in is unavailable here.</p>
            : linkGoogle ? (
            <form onSubmit={connectGoogle} className="mt-5 w-full space-y-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 sm:p-5">
              <p className="break-words text-sm text-[var(--nx-muted)]">Confirm your current password and choose the Google account that uses {user.email}.</p>
              <label htmlFor="google-current-password" className="block text-sm font-medium text-[var(--nx-text)]">Current password</label>
              <input
                id="google-current-password"
                type="password"
                autoComplete="current-password"
                value={googlePassword}
                onChange={(e) => setGooglePassword(e.target.value)}
                required
                className="nx-workspace-field min-h-10 w-full sm:max-w-xl"
              />
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={busy} className={`${securityLink} min-h-12 px-4 [&_svg]:size-5`}>
                  <GoogleAuthIcon />
                  {busy ? "Opening Google…" : "Continue to Google"}
                </button>
                <button type="button" disabled={busy} onClick={() => { setLinkGoogle(false); setGooglePassword(""); }} className={securityLink}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" disabled={busy} onClick={() => setLinkGoogle(true)} className={`mt-4 ${securityLink} min-h-12 px-4 [&_svg]:size-5`}>
              <GoogleAuthIcon />
              {accounts.some((a) => a.provider === "google") ? "Reconnect Google" : "Connect Google"}
            </button>
          )
        )}
      </section>

      <section id="two-factor-authentication" aria-labelledby="two-factor-heading" className="nx-surface w-full scroll-mt-24 border-[var(--nx-border)] p-4 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="two-factor-heading" className="text-xl font-semibold text-[var(--nx-text)]">Two-factor authentication</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">
              {!status ? "Your two-factor status has not loaded."
                : status.enabled
                ? status.method === "EMAIL"
                  ? "Enabled — an emailed code is required at every login."
                  : "Enabled — an authenticator code is required at every login."
                : status.pending
                  ? "Enrolment started but not yet confirmed."
                  : "Add a second step with an authenticator app or an emailed code."}
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-bold ${
              status?.enabled
                ? "bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
            }`}
          >
            {status ? (status.enabled ? "ON" : "OFF") : "—"}
          </span>
        </div>

        {recoveryCodes && (
          <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <div className="text-sm font-semibold">Save your recovery codes</div>
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">
              Store these somewhere safe. Each works once if you lose access to your
              {status?.method === "EMAIL" ? " email" : " authenticator"}. They won&apos;t be
              shown again.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm text-[var(--nx-text)]">
              {recoveryCodes.map((c) => (
                <div
                  key={c}
                  className="rounded border border-amber-200 dark:border-amber-900 bg-[var(--nx-surface)] px-2 py-1 text-center tracking-widest"
                >
                  {c}
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  setRecoveryFeedback(null);
                  try {
                    await navigator.clipboard.writeText(recoveryCodes.join("\n"));
                    setRecoveryFeedback({ copied: true, text: "Recovery codes copied to clipboard." });
                  } catch {
                    setRecoveryFeedback({ copied: false, text: "Clipboard unavailable. Select and copy the recovery codes manually." });
                  }
                }}
                className="nx-workspace-button min-h-10"
              >
                Copy all
              </button>
              <button
                type="button"
                onClick={() => { setRecoveryCodes(null); setRecoveryFeedback(null); }}
                className="nx-workspace-button nx-workspace-button-primary min-h-10"
              >
                I&apos;ve saved them
              </button>
            </div>
            {recoveryFeedback && <p role={recoveryFeedback.copied ? "status" : "alert"} className="mt-3 text-sm">{recoveryFeedback.text}</p>}
          </div>
        )}

        {status?.enabled && !recoveryCodes && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2">
            <span className="text-xs text-[var(--nx-muted)]">
              {status.recoveryCodesRemaining} recovery code
              {status.recoveryCodesRemaining === 1 ? "" : "s"} remaining
            </span>
            <button
              type="button"
              onClick={() => void regenerateRecoveryCodes()}
              disabled={busy}
              className={securityLink}
            >
              Regenerate
            </button>
          </div>
        )}

        {status && !status.enabled && !challenge && !emailEnrolling && (
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void beginEnroll()}
              disabled={busy}
              className="nx-workspace-button nx-workspace-button-primary min-h-10"
            >
              {busy ? "Starting..." : "Use authenticator app"}
            </button>
            <button
              type="button"
              onClick={() => void beginEmailEnroll()}
              disabled={busy}
              className={securityLink}
            >
              {busy ? "Starting..." : "Use email code"}
            </button>
          </div>
        )}

        {status?.enabled && !disabling && (
          <button
            type="button"
            onClick={() => void beginDisable()}
            disabled={busy}
            className={`mt-5 ${destructiveAction}`}
          >
            Disable two-factor
          </button>
        )}

        {disabling && (
          <form onSubmit={disable} className="mt-5 border-t border-[var(--nx-border)] pt-5">
            <label className="block text-sm font-medium text-[var(--nx-text)]">
              Current {status?.method === "EMAIL" ? "email" : "authenticator"} code or recovery code
              <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" minLength={6} maxLength={32} required className={codeField} />
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="submit" disabled={busy || code.trim().length < 6} className={destructiveAction}>
                {busy ? "Working..." : "Confirm & disable"}
              </button>
              <button type="button" disabled={busy} onClick={() => { setDisabling(false); setCode(""); setErr(null); setNotice(null); }} className={securityLink}>Cancel</button>
            </div>
          </form>
        )}

        {challenge && (
          <div className="mt-5 border-t border-[var(--nx-border)] pt-5">
            <h3 className="text-sm font-semibold text-[var(--nx-text)]">{challenge.qrCodeDataUrl ? "1. Scan the QR code" : "1. Add the setup key to your app"}</h3>
            {challenge.qrCodeDataUrl && <>
              <p className="mt-1 text-xs text-[var(--nx-muted)]">Use Google Authenticator, Authy, 1Password or another authenticator app.</p>
              <img src={challenge.qrCodeDataUrl} width={192} height={192} alt="Authenticator setup QR code" className="mt-3 rounded-xl border border-[var(--nx-border)]" />
            </>}
            <details open={challenge.qrCodeDataUrl ? undefined : true} className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-[var(--nx-text)]">Set up manually</summary>
              <p className="mt-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 font-mono text-sm tracking-widest text-[var(--nx-text)] break-all">
                {challenge.secret}
              </p>
              <a href={challenge.otpauthUrl} className="mt-2 inline-block text-xs font-semibold text-emerald-700 dark:text-emerald-300 underline">
                Open in authenticator app
              </a>
            </details>

            <form onSubmit={confirmEnroll} className="mt-4">
              <label className="block text-sm font-medium text-[var(--nx-text)]">
                2. Enter the 6-digit code
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  className={codeField}
                />
              </label>
              <div className="mt-4 flex gap-2">
                <button
                  type="submit"
                  disabled={busy || !/^\d{6}$/.test(code)}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10"
                >
                  {busy ? "Verifying..." : "Confirm & enable"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChallenge(null);
                    setCode("");
                  }}
                  className={securityLink}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {emailEnrolling && (
          <div className="mt-5 border-t border-[var(--nx-border)] pt-5">
            <div className="text-sm font-semibold text-[var(--nx-text)]">Check your email</div>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">
              We sent a 6-digit code to {user.email}. Enter it below to enable email
              two-factor authentication.
            </p>
            <form onSubmit={confirmEmailEnroll} className="mt-4">
              <label className="block text-sm font-medium text-[var(--nx-text)]">
                Verification code
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                  className={codeField}
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy || code.trim().length !== 6}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10"
                >
                  {busy ? "Verifying..." : "Confirm & enable"}
                </button>
                <button
                  type="button"
                  onClick={() => void resendEmailCode()}
                  disabled={busy}
                  className={securityLink}
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmailEnrolling(false);
                    setCode("");
                  }}
                  className={securityLink}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
      </section>

      {user.tenantId && (
        <section aria-labelledby="whatsapp-sign-in-alerts-heading" className="nx-surface mt-6 w-full border-[var(--nx-border)] p-4 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 id="whatsapp-sign-in-alerts-heading" className="text-xl font-semibold text-[var(--nx-text)]">WhatsApp sign-in alerts</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">Get a WhatsApp message after a successful sign-in.</p>
            </div>
            <Link href="/settings/whatsapp-notifications#sign-in-alerts" className={securityLink}>
              Manage alerts
            </Link>
          </div>
        </section>
      )}

      {user.role === "BUSINESS_ADMIN" && <PasskeysPanel />}

      <section id="trusted-devices" aria-labelledby="trusted-devices-heading" className="nx-surface mt-6 w-full scroll-mt-24 border-[var(--nx-border)] p-4 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="trusted-devices-heading" className="font-semibold text-[var(--nx-text)]">Trusted devices</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">
              Browsers that skip the two-step code for 30 days. They still need your password.
              All are removed when you change your password or turn off two-step sign-in.
            </p>
          </div>
          {devices.length > 1 && (
            <button type="button" onClick={() => void removeDevice(null)} className={destructiveAction}>Remove all</button>
          )}
        </div>
        {devices.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--nx-muted)]">No trusted devices. Tick &quot;Trust this device&quot; when you enter a code at sign-in.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--nx-border)]">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--nx-text)]">{d.label}</div>
                  <div className="text-xs text-[var(--nx-muted)]">
                    Trusted {new Date(d.createdAt).toLocaleDateString()} · until {new Date(d.expiresAt).toLocaleDateString()}
                    {d.lastUsedAt ? ` · last used ${new Date(d.lastUsedAt).toLocaleDateString()}` : ""}
                  </div>
                </div>
                <button type="button" onClick={() => void removeDevice(d.id)} className={securityLink}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {activity.length > 0 && (
        <section aria-labelledby="sign-in-activity-heading" className="nx-surface mt-6 w-full border-[var(--nx-border)] p-4 sm:p-7">
          <h2 id="sign-in-activity-heading" className="text-lg font-semibold text-[var(--nx-text)]">Recent sign-in activity</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            Recent authentication events on your account. See something you don&apos;t
            recognize? Change your password and review your two-factor settings.
          </p>
          <ul className="mt-4 divide-y divide-[var(--nx-border)]">
            {activity.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className={`text-sm font-medium ${a.ok ? "text-[var(--nx-text)]" : "text-red-700 dark:text-red-300"}`}>
                    {activityTitle(a)}
                  </div>
                  <div className="break-words text-xs text-[var(--nx-muted)]">
                    {[a.browser && a.os ? `${a.browser} on ${a.os}` : a.browser ?? a.os, [a.city, a.country].filter(Boolean).join(", "), a.ip].filter(Boolean).join(" · ") || "Unknown device"}
                  </div>
                </div>
                <time className="text-xs text-[var(--nx-muted)] sm:shrink-0" dateTime={a.createdAt}>
                  {new Date(a.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </DashboardShell>
  );
}
