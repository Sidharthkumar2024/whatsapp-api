"use client";

// Security settings — two-factor authentication (Complete Planning PDF §28).
// Self-service enrolment for the TOTP backend (/api/v1/2fa): enable →
// scan/enter the secret in an authenticator app → confirm with a code →
// it's then required at login. English-first; localisation is a follow-up.

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { GoogleAuthIcon } from "../(auth)/GoogleAuthIcon";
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

interface Passkey {
  id: string;
  name: string;
  site: string;
  synced: boolean;
  createdAt: string;
  lastUsedAt: string | null;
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

const securityLink = "nx-workspace-button min-h-10";
const codeField = "nx-workspace-field mt-1 block w-44 py-2 font-mono text-lg tracking-widest";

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
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [googleAvailable, setGoogleAvailable] = useState<boolean | null>(null);
  const [linkGoogle, setLinkGoogle] = useState(false);
  const [googlePassword, setGooglePassword] = useState("");
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [activity, setActivity] = useState<LoginActivity[]>([]);
  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  // Passkeys (ADR-081)
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [addingPasskey, setAddingPasskey] = useState(false);
  const [pkPassword, setPkPassword] = useState("");
  const [pkCode, setPkCode] = useState("");
  const [pkName, setPkName] = useState("");
  const [pkBusy, setPkBusy] = useState(false);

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
      const [events, trusted, keys] = await Promise.all([
        api.get<LoginActivity[]>("/api/v1/security/sign-ins?limit=30"),
        api.get<TrustedDevice[]>("/api/v1/security/trusted-devices"),
        api.get<Passkey[]>("/api/v1/passkeys"),
      ]);
      setActivity(events);
      setDevices(trusted);
      setPasskeys(keys);
    } catch {
      // non-fatal — leave the lists empty
    }
  }

  async function addPasskey(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPkBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const { startRegistration } = await import("@simplewebauthn/browser");
      const options = await api.post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/v1/passkeys/register/options", {
        password: pkPassword,
        twoFactorCode: pkCode.trim() || undefined,
      });
      const response = await startRegistration({ optionsJSON: options });
      await api.post("/api/v1/passkeys/register/verify", { response, name: pkName.trim() || undefined });
      setAddingPasskey(false);
      setPkPassword("");
      setPkCode("");
      setPkName("");
      setNotice("Passkey added. You can now sign in with it on this website.");
      await loadActivity();
    } catch (e2) {
      if (e2 instanceof Error && (e2.name === "NotAllowedError" || e2.name === "AbortError")) setErr("Passkey creation was cancelled.");
      else setErr(e2 instanceof Error ? e2.message : "Unable to add the passkey.");
    } finally {
      setPkBusy(false);
    }
  }

  async function renamePasskey(p: Passkey) {
    const name = window.prompt("Passkey name", p.name);
    if (!name || !name.trim()) return;
    try {
      setPasskeys(await api.patch<Passkey[]>(`/api/v1/passkeys/${p.id}`, { name: name.trim() }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Unable to rename.");
    }
  }

  async function removePasskeyItem(p: Passkey) {
    if (!window.confirm(`Remove the passkey "${p.name}"? It will no longer sign you in.`)) return;
    try {
      await api.delete(`/api/v1/passkeys/${p.id}`);
      setNotice("Passkey removed.");
      await loadActivity();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Unable to remove the passkey.");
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
        <h1 className="text-2xl font-semibold text-slate-950">Security</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Manage how you sign in and review activity on your Nexa Flow account.
        </p>
        <nav aria-label="Security shortcuts" className="mt-4 flex flex-wrap gap-2">
          <a href="#connected-accounts" className={securityLink}><GoogleAuthIcon /> Google sign-in</a>
          <a href="#two-factor-authentication" className={securityLink}>Two-factor authentication</a>
          {user.tenantId && <Link href="/settings/whatsapp-notifications#sign-in-alerts" className={securityLink}>WhatsApp sign-in alerts</Link>}
        </nav>
      </div>

      {err && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <section id="two-factor-authentication" aria-labelledby="two-factor-heading" className="max-w-xl scroll-mt-24 rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h2 id="two-factor-heading" className="font-semibold text-slate-950">Two-factor authentication</h2>
            <p className="mt-1 text-sm text-slate-500">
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
                ? "bg-emerald-50 text-emerald-700"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {status ? (status.enabled ? "ON" : "OFF") : "—"}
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

        {status && !status.enabled && !challenge && !emailEnrolling && (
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

        {status?.enabled && !disabling && (
          <button
            type="button"
            onClick={() => void beginDisable()}
            disabled={busy}
            className="mt-5 rounded-md border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            Disable two-factor
          </button>
        )}

        {disabling && (
          <form onSubmit={disable} className="mt-5 border-t border-slate-100 pt-5">
            <label className="block text-sm font-medium text-slate-700">
              Current {status?.method === "EMAIL" ? "email" : "authenticator"} code or recovery code
              <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" minLength={6} maxLength={32} required className={codeField} />
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="submit" disabled={busy || code.trim().length < 6} className="rounded-md border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
                {busy ? "Working..." : "Confirm & disable"}
              </button>
              <button type="button" disabled={busy} onClick={() => { setDisabling(false); setCode(""); setErr(null); setNotice(null); }} className={securityLink}>Cancel</button>
            </div>
          </form>
        )}

        {challenge && (
          <div className="mt-5 border-t border-slate-100 pt-5">
            <h3 className="text-sm font-semibold text-slate-950">{challenge.qrCodeDataUrl ? "1. Scan the QR code" : "1. Add the setup key to your app"}</h3>
            {challenge.qrCodeDataUrl && <>
              <p className="mt-1 text-xs text-slate-500">Use Google Authenticator, Authy, 1Password or another authenticator app.</p>
              <img src={challenge.qrCodeDataUrl} width={192} height={192} alt="Authenticator setup QR code" className="mt-3 rounded-lg border border-slate-200" />
            </>}
            <details open={challenge.qrCodeDataUrl ? undefined : true} className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">Set up manually</summary>
              <p className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-sm tracking-widest text-slate-900 break-all">
                {challenge.secret}
              </p>
              <a href={challenge.otpauthUrl} className="mt-2 inline-block text-xs font-semibold text-emerald-700 underline">
                Open in authenticator app
              </a>
            </details>

            <form onSubmit={confirmEnroll} className="mt-4">
              <label className="block text-sm font-medium text-slate-700">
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

      <section id="connected-accounts" aria-labelledby="connected-accounts-heading" className="mt-6 max-w-xl scroll-mt-24 rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <h2 id="connected-accounts-heading" className="font-semibold text-slate-950">Connected accounts</h2>
        <p className="mt-1 text-sm text-slate-500">
          Connect Google to use it the next time you sign in.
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
                  <div className="flex items-center gap-2 text-sm font-medium capitalize text-slate-900">{a.provider === "google" && <GoogleAuthIcon />}{a.provider}</div>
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
        {!accounts.some((a) => a.provider === "google" && !a.requiresReconnect) && (
          googleAvailable === null ? <p role="status" className="mt-3 text-sm text-slate-500">Checking Google sign-in availability…</p>
            : !googleAvailable ? <p className="mt-3 text-sm text-slate-500">Google sign-in is unavailable here.</p>
            : linkGoogle ? (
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
                <button type="submit" disabled={busy} className={securityLink}>
                  <GoogleAuthIcon />
                  {busy ? "Opening Google…" : "Continue to Google"}
                </button>
                <button type="button" disabled={busy} onClick={() => { setLinkGoogle(false); setGooglePassword(""); }} className="text-sm text-slate-700">
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" disabled={busy} onClick={() => setLinkGoogle(true)} className={`mt-4 ${securityLink}`}>
              <GoogleAuthIcon />
              {accounts.some((a) => a.provider === "google") ? "Reconnect Google" : "Connect Google"}
            </button>
          )
        )}
      </section>

      <section id="passkeys" aria-labelledby="passkeys-heading" className="mt-6 max-w-xl scroll-mt-24 rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="passkeys-heading" className="font-semibold text-slate-950">Passkeys</h2>
            <p className="mt-1 text-sm text-slate-500">
              Sign in with your fingerprint, face or device PIN instead of a password and code. A passkey works only on the website where you added it.
            </p>
          </div>
          {!addingPasskey && (
            <button type="button" onClick={() => setAddingPasskey(true)} className="shrink-0 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">Add a passkey</button>
          )}
        </div>
        {addingPasskey && (
          <form onSubmit={addPasskey} className="mt-3 space-y-2 rounded-md border border-slate-200 p-3">
            <p className="text-xs text-slate-500">Confirm it&apos;s you first.</p>
            <label className="block text-xs font-semibold text-slate-600">Password
              <input type="password" required autoComplete="current-password" value={pkPassword} onChange={(e) => setPkPassword(e.target.value)} className="nx-workspace-field mt-1 block w-full py-2" />
            </label>
            {status?.enabled && (
              <label className="block text-xs font-semibold text-slate-600">Two-step code
                <input autoComplete="one-time-code" required value={pkCode} onChange={(e) => setPkCode(e.target.value)} maxLength={32} className="nx-workspace-field mt-1 block w-44 py-2 font-mono" />
              </label>
            )}
            <label className="block text-xs font-semibold text-slate-600">Name (optional)
              <input value={pkName} onChange={(e) => setPkName(e.target.value)} maxLength={60} placeholder="e.g. Work laptop" className="nx-workspace-field mt-1 block w-full py-2" />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={pkBusy} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{pkBusy ? "Waiting for your device…" : "Continue"}</button>
              <button type="button" onClick={() => setAddingPasskey(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs">Cancel</button>
            </div>
          </form>
        )}
        {passkeys.length === 0 ? (
          !addingPasskey && <p className="mt-3 text-sm text-slate-500">No passkeys yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {passkeys.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">{p.name}</div>
                  <div className="text-xs text-slate-500">
                    {p.site}{p.synced ? " · synced across devices" : ""} · added {new Date(p.createdAt).toLocaleDateString()}
                    {p.lastUsedAt ? ` · last used ${new Date(p.lastUsedAt).toLocaleDateString()}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={() => void renamePasskey(p)} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Rename</button>
                  <button type="button" onClick={() => void removePasskeyItem(p)} className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="trusted-devices" aria-labelledby="trusted-devices-heading" className="mt-6 max-w-xl scroll-mt-24 rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="trusted-devices-heading" className="font-semibold text-slate-950">Trusted devices</h2>
            <p className="mt-1 text-sm text-slate-500">
              Browsers that skip the two-step code for 30 days. They still need your password.
              All are removed when you change your password or turn off two-step sign-in.
            </p>
          </div>
          {devices.length > 1 && (
            <button type="button" onClick={() => void removeDevice(null)} className="shrink-0 rounded-md border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">Remove all</button>
          )}
        </div>
        {devices.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No trusted devices. Tick &quot;Trust this device&quot; when you enter a code at sign-in.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">{d.label}</div>
                  <div className="text-xs text-slate-500">
                    Trusted {new Date(d.createdAt).toLocaleDateString()} · until {new Date(d.expiresAt).toLocaleDateString()}
                    {d.lastUsedAt ? ` · last used ${new Date(d.lastUsedAt).toLocaleDateString()}` : ""}
                  </div>
                </div>
                <button type="button" onClick={() => void removeDevice(d.id)} className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Remove</button>
              </li>
            ))}
          </ul>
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
                  <div className={`text-sm font-medium ${a.ok ? "text-slate-900" : "text-red-700"}`}>
                    {activityTitle(a)}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {[a.browser && a.os ? `${a.browser} on ${a.os}` : a.browser ?? a.os, [a.city, a.country].filter(Boolean).join(", "), a.ip].filter(Boolean).join(" · ") || "Unknown device"}
                  </div>
                </div>
                <time className="shrink-0 text-xs text-slate-400" dateTime={a.createdAt}>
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
