"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { signup, ApiClientError } from "../../../src/lib/api";
import { billingIntentHref, type BillingIntent } from "../../../src/lib/billingIntent";
import { consumeGoogleSignupIntent, getGoogleSignupAvailability, googleSignupBillingIntent, saveGoogleSignupIntent } from "../../../src/lib/googleLogin";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { GoogleAuthIcon } from "../GoogleAuthIcon";
import { PasswordInput } from "../PasswordInput";
import { usePartnerPortal } from "../../../src/hooks/usePartnerPortal";

// A partner's referral link is /signup?ref=CODE. The code is kept for 30 days
// so the visitor still counts if they come back later to finish signing up.
const REF_KEY = "nx_referral";
const REF_DAYS = 30;

function readReferral(): string | undefined {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase();
    if (fromUrl && /^[A-Z0-9]{8}$/.test(fromUrl)) {
      window.localStorage.setItem(REF_KEY, JSON.stringify({ code: fromUrl, at: Date.now() }));
      return fromUrl;
    }
    const saved = JSON.parse(window.localStorage.getItem(REF_KEY) ?? "null") as { code?: string; at?: number } | null;
    if (saved?.code && saved.at && Date.now() - saved.at < REF_DAYS * 86_400_000) return saved.code;
  } catch {
    // Storage blocked: the link still works for this visit only.
  }
  return undefined;
}

const GOOGLE_SIGNUP_ERRORS: Record<string, string> = {
  google_signup_unavailable: "Google signup is currently unavailable.",
  google_disabled: "Google signup is currently unavailable.",
  google_denied: "Google signup was cancelled.",
  google_state: "Your Google signup expired. Please try again.",
  google_unverified: "Your Google email address isn't verified.",
  google_domain: "Your Google account's domain isn't allowed here.",
  google_email_challenge: "Create your account using the email form to verify this address.",
  google_verification_failed: "Google signup could not be verified. Please try again.",
};

export function SignupForm({
  billingIntent: requestedIntent,
  signInHref: loginPath,
  pricingHref,
  googleErrorCode,
}: {
  billingIntent: BillingIntent;
  signInHref: string;
  pricingHref: string;
  googleErrorCode?: string;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleLoginOrigin, setGoogleLoginOrigin] = useState<string | null>(null);
  const [recoveredIntent, setRecoveredIntent] = useState<BillingIntent | null>(null);
  const [referralCode, setReferralCode] = useState<string | undefined>(undefined);
  const googleError = googleErrorCode && Object.prototype.hasOwnProperty.call(GOOGLE_SIGNUP_ERRORS, googleErrorCode)
    ? GOOGLE_SIGNUP_ERRORS[googleErrorCode] : null;
  const billingIntent = googleError && !requestedIntent.billing && !requestedIntent.plan
    ? recoveredIntent ?? requestedIntent : requestedIntent;
  const signInHref = billingIntentHref(loginPath, billingIntent);
  const googleIntent = googleSignupBillingIntent(billingIntent);
  // On a partner's domain sign-ups become that partner's trials, which the
  // Google flow can't do yet, so only the email form is offered there.
  const portal = usePartnerPortal();
  const onPartnerSite = portal === null || portal.found;
  const googleSignupHref = googleLoginOrigin && !onPartnerSite
    ? new URL(billingIntentHref("/login/google-signup", googleIntent), googleLoginOrigin).href : null;

  useEffect(() => { setReferralCode(readReferral()); }, []);

  useEffect(() => {
    if (googleError) {
      const saved = consumeGoogleSignupIntent();
      if (saved) setRecoveredIntent(saved);
    }
  }, [googleError]);

  useEffect(() => {
    let active = true;
    void getGoogleSignupAvailability("signup").then((availability) => {
      if (active) setGoogleLoginOrigin(availability?.webOrigin ?? null);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      const { message } = await signup({
        name: name.trim(),
        companyName: companyName.trim(),
        email: email.trim(),
        password,
        selectedPlanName:
          billingIntent.billing && billingIntent.plan
            ? billingIntent.plan
            : undefined,
        referralCode: portal?.found ? undefined : referralCode,
      });
      setDone(message);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : t("auth.signup.failed");
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <>
        <h1 className="text-xl font-semibold">{t("auth.signup.checkEmailTitle")}</h1>
        <p role="status" className="mt-2 text-sm text-slate-600">{done}</p>
        <p className="mt-6 text-sm">
          <Link
            href={signInHref}
            className="font-medium text-emerald-700 hover:underline"
          >
            {t("auth.signup.backToLogin")}
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t("auth.signup.title")}</h1>
        <Link
          href={signInHref}
          className="inline-flex min-h-10 items-center rounded-lg border border-[#ccd9c5] px-3 text-sm font-semibold text-[#34571b] hover:bg-[#f5f8ef] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]"
        >
          {t("auth.login.title")}
        </Link>
      </div>
      <p className="mt-2 text-sm leading-6 text-[#526053]">{t("auth.signup.subtitle")}</p>
      <div className="mt-4 rounded-xl border border-[#dce7d5] bg-[#f5f8ef] p-3 text-sm text-[#34571b]">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="font-semibold">Start on Free</p>
          <Link href={pricingHref} className="font-semibold underline underline-offset-4">Compare plans</Link>
        </div>
        {billingIntent.billing && billingIntent.plan && (
          <p className="mt-1 break-words">{t("auth.signup.selectedPlanNamed", { plan: billingIntent.plan })}</p>
        )}
        <p className="mt-1 leading-5">
          Verify your email to access your account. You can request a paid upgrade in Subscription after signing in.
        </p>
      </div>

      {googleError && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{googleError}</p>
      )}
      {googleSignupHref && (
        <a href={googleSignupHref} referrerPolicy="no-referrer" onClick={() => saveGoogleSignupIntent(googleIntent)}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#80937b] bg-white px-4 py-2.5 text-sm font-semibold text-[#39483a] hover:bg-[#f5f8ef] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
          <GoogleAuthIcon />
          Create account with Google
        </a>
      )}

      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700" htmlFor="signup-name">
            {t("auth.signup.name")}
          </label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1.5 block w-full px-3 py-2.5 text-base sm:text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700" htmlFor="signup-company">
            {t("auth.signup.company")}
          </label>
          <input
            id="signup-company"
            type="text"
            autoComplete="organization"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className="mt-1.5 block w-full px-3 py-2.5 text-base sm:text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700" htmlFor="signup-email">
            {t("auth.signup.email")}
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 block w-full px-3 py-2.5 text-base sm:text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700" htmlFor="signup-password">
            {t("auth.common.password")}
          </label>
          <PasswordInput
            id="signup-password"
            autoComplete="new-password"
            aria-describedby="signup-password-hint"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p id="signup-password-hint" className="mt-1.5 text-xs leading-5 text-[#526053]">
            {t("auth.signup.passwordHint")}
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full px-4 py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          {busy ? t("auth.signup.submitting") : t("auth.login.createAccount")}
        </button>
      </form>

    </>
  );
}
