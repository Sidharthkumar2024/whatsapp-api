"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  login,
  fetchMe,
  resendVerification,
  saveSignInTokens,
  captureBrowserSession,
  assertBrowserSessionCurrent,
  tokenStore,
  ApiClientError,
} from "../../../src/lib/api";
import { beginGoogleBrowserFlow, getGoogleLoginAvailability } from "../../../src/lib/googleLogin";
import { signInDestination } from "../../../src/hooks/useAuth";
import { navigatePlatform } from "../../../src/lib/platformOrigins";
import { useI18n } from "../../../src/i18n/I18nProvider";
import type { BillingIntent } from "../../../src/lib/billingIntent";
import { GoogleAuthIcon } from "../GoogleAuthIcon";
import { PasskeyLogin } from "./PasskeyLogin";
import { PasswordInput } from "../PasswordInput";

interface LoginError {
  message: string;
  hint?: string;
  canResendVerification?: boolean;
}

function explainLoginError(err: unknown): LoginError {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case "INVALID_CREDENTIALS":
        return { message: "Email or password is incorrect." };
      case "TOO_MANY_REQUESTS":
        return {
          message: err.message,
          hint: "Wait for the countdown before trying again.",
        };
      case "EMAIL_NOT_VERIFIED":
        return {
          message: "Please verify your email before logging in.",
          hint: "Check your inbox for the verification link, or send a fresh one below.",
          canResendVerification: true,
        };
      case "FORBIDDEN":
        return { message: err.message };
      default:
        return { message: err.message };
    }
  }
  return {
    message: "Can't reach the server.",
    hint: "Check your connection and try again.",
  };
}

const GOOGLE_LOGIN_ERRORS: Record<string, string> = {
  google_disabled: "Google sign-in is currently unavailable.",
  google_denied: "Google sign-in was cancelled.",
  google_state: "Google sign-in expired. Please try again.",
  google_unverified: "Your Google email address isn't verified.",
  google_domain: "Your Google account's domain isn't allowed here.",
  google_verification_failed: "Google sign-in could not be verified. Please try again.",
  google_no_account: "Sign in with your password, then connect Google in Security settings.",
};

export function LoginForm({
  billingIntent,
  createAccountHref,
  inboxRequested = false,
  partnerPortal,
}: {
  billingIntent: BillingIntent;
  createAccountHref: string;
  inboxRequested?: boolean;
  partnerPortal?: "partner" | "reseller";
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [signInMode, setSignInMode] = useState<"workspace" | "agent">("workspace");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [rememberDevice, setRememberDevice] = useState(false);
  const [error, setError] = useState<LoginError | null>(null);
  const [resendDone, setResendDone] = useState<string | null>(null);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [googleStart, setGoogleStart] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const openInbox = inboxRequested || signInMode === "agent";
  const formBusy = busy || resendBusy || googleBusy || passkeyBusy;

  useEffect(() => {
    void getGoogleLoginAvailability()
      .then(setGoogleStart)
      .catch(() => undefined);
    const code = new URLSearchParams(window.location.search).get("error");
    if (code && GOOGLE_LOGIN_ERRORS[code])
      setGoogleError(GOOGLE_LOGIN_ERRORS[code]);
  }, []);

  async function continueWithGoogle() {
    if (!googleStart || formBusy) return;
    setGoogleBusy(true);
    setGoogleError(null);
    try {
      const challenge = await beginGoogleBrowserFlow("login", billingIntent, openInbox);
      const url = new URL(`${googleStart}/start`);
      url.searchParams.set("challenge", challenge);
      window.location.assign(url.toString());
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : "Google sign-in could not start.");
      setGoogleBusy(false);
    }
  }

  useEffect(() => {
    if (!retrySeconds) return;
    const timer = window.setTimeout(() => setRetrySeconds(seconds => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [retrySeconds]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formBusy || retrySeconds) return;
    setError(null);
    setResendDone(null);
    setBusy(true);
    const session = captureBrowserSession();
    try {
      const { user } = await login(email.trim(), password, twoFactorCode.trim() || undefined, { rememberDevice, session });
      assertBrowserSessionCurrent(session);
      navigatePlatform(signInDestination(user, billingIntent, openInbox), router.push);
    } catch (err) {
      if (err instanceof ApiClientError && err.retryAfterSeconds) setRetrySeconds(err.retryAfterSeconds);
      if (err instanceof ApiClientError && err.code === "TWO_FACTOR_REQUIRED") setTwoFactorRequired(true);
      setError(explainLoginError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onResendVerification() {
    if (formBusy || !error?.canResendVerification) return;
    setResendDone(null);
    setResendBusy(true);
    try {
      const { message } = await resendVerification(email.trim());
      setError(null);
      setResendDone(message);
    } catch (err) {
      setError({ ...explainLoginError(err), canResendVerification: true });
    } finally {
      setResendBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">
          {partnerPortal === "reseller" ? "Reseller portal sign in" : partnerPortal === "partner" ? "Partner portal sign in" : t("auth.login.title")}
        </h1>
        <Link
          href={createAccountHref}
          className="inline-flex min-h-10 items-center rounded-lg border border-[#ccd9c5] px-3 text-sm font-semibold text-[#34571b] hover:bg-[#f5f8ef] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]"
        >
          {partnerPortal === "partner" ? "Apply for a partner account" : t("auth.login.createAccount")}
        </Link>
      </div>
      {!partnerPortal ? <div role="group" aria-label="Sign-in mode" className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-[#edf2e8] p-1">
        {(["workspace", "agent"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={signInMode === mode}
            disabled={formBusy}
            onClick={() => setSignInMode(mode)}
            className={`min-h-10 rounded-lg px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[#34571b] ${
              signInMode === mode ? "bg-white text-[#2e4b1d] shadow-sm" : "text-[#526053] hover:bg-white/60"
            }`}
          >
            {mode === "workspace" ? "Account owner" : "Agent"}
          </button>
        ))}
      </div> : null}
      <p className="mt-2 text-sm leading-6 text-[#526053]">
        {partnerPortal
          ? "Use the email and password for your partner account."
          : signInMode === "agent"
          ? "Use the account your administrator gave you to open the team inbox."
          : t("auth.login.subtitle")}
      </p>
      {billingIntent.billing && (
        <div className="mt-4 rounded-xl border border-[#dce7d5] bg-[#f5f8ef] p-3 text-sm text-[#34571b]">
          {billingIntent.plan && <p className="break-words font-semibold">Selected plan: {billingIntent.plan}</p>}
          <p>Sign in to review your plan and available upgrades in Subscription.</p>
        </div>
      )}

      {googleError && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {googleError}
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div>
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="email"
          >
            {t("auth.common.email")}
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            readOnly={formBusy}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setTwoFactorRequired(false);
              setTwoFactorCode("");
              setError(null);
              setResendDone(null);
            }}
            className="mt-1.5 block w-full px-3 py-2.5 text-base sm:text-sm"
          />
        </div>

        {twoFactorRequired && (
          <div>
            <label htmlFor="two-factor-code" className="block text-sm font-medium text-slate-700">Verification or recovery code</label>
            <input id="two-factor-code" autoComplete="one-time-code" value={twoFactorCode}
              onChange={(e) => setTwoFactorCode(e.target.value)} required maxLength={32}
              className="mt-1.5 block w-full px-3 py-2.5 text-base sm:text-sm" />
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={rememberDevice} onChange={(e) => setRememberDevice(e.target.checked)} />
              Trust this device for 30 days (don&apos;t ask for a code here)
            </label>
          </div>
        )}
        <div>
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="password"
          >
            {t("auth.common.password")}
          </label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Link
            href="/reset-password"
            className="mt-2 inline-flex min-h-9 items-center text-sm underline-offset-4 hover:underline"
          >
            {t("auth.login.forgotPassword")}
          </Link>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            <div className="font-medium">{error.message}</div>
            {error.hint && (
              <div className="mt-1 text-xs text-red-600/80">{error.hint}</div>
            )}
            {error.canResendVerification && (
              <button
                type="button"
                onClick={onResendVerification}
                disabled={formBusy || !email.trim()}
                className="mt-3 block font-medium text-red-800 underline disabled:opacity-60"
              >
                {resendBusy
                  ? t("auth.login.resending")
                  : t("auth.login.resend")}
              </button>
            )}
          </div>
        )}

        {resendDone && (
          <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {resendDone}
          </div>
        )}

        <button
          type="submit"
          disabled={formBusy || retrySeconds > 0}
          className="w-full px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          {busy ? t("auth.login.submitting") : retrySeconds ? `Try again in ${retrySeconds}s` : t("auth.login.submit")}
        </button>
      </form>

      {googleStart && (
        <>
          <div aria-hidden="true" className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-[#596957]">
            <span className="h-px flex-1 bg-slate-200" />
            or
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <button
            type="button"
            disabled={formBusy}
            onClick={() => void continueWithGoogle()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#80937b] bg-white px-4 py-2.5 text-sm font-semibold text-[#39483a] hover:bg-[#f5f8ef] disabled:opacity-60"
          >
            <GoogleAuthIcon />
            {googleBusy ? "Opening Google…" : "Continue with Google"}
          </button>
        </>
      )}

      {signInMode === "workspace" && (
        <PasskeyLogin disabled={busy || resendBusy || googleBusy} showDivider={!googleStart} onBusy={setPasskeyBusy} onSignIn={async (tokens, session) => {
          await saveSignInTokens(tokens, session);
          const user = await fetchMe();
          assertBrowserSessionCurrent(session);
          if (!user) {
            tokenStore.clear();
            throw new Error("Your Nexa Flow session could not be loaded.");
          }
          navigatePlatform(signInDestination(user, billingIntent, openInbox), router.push);
        }} />
      )}

    </>
  );
}
