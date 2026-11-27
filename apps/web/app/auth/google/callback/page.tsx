"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthTokens } from "@nexaflow/shared";
import { api, ApiClientError, captureBrowserSession, assertBrowserSessionCurrent, type BrowserSessionSnapshot } from "../../../../src/lib/api";
import { billingIntentHref, type BillingIntent } from "../../../../src/lib/billingIntent";
import { isPlatformSessionOrigin, loginHref, navigatePlatform, signupHref } from "../../../../src/lib/platformOrigins";
import {
  completeGoogleSession,
  consumeGoogleBrowserFlow,
  saveGoogleTwoFactor,
  type GoogleTwoFactor,
} from "../../../../src/lib/googleLogin";

type SignupHandoff = {
  input: { verifier: string; ticket?: string };
  credentials: RequestCredentials;
  billingIntent: BillingIntent;
  session: BrowserSessionSnapshot;
};

export default function GoogleCallbackPage() {
  const router = useRouter();
  const started = useRef(false);
  const submitting = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [back, setBack] = useState({ href: "/login", label: "Back to sign in" });
  const [signup, setSignup] = useState<SignupHandoff | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [busy, setBusy] = useState(false);
  const [existingAccountHref, setExistingAccountHref] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const hosted = isPlatformSessionOrigin();
    const ticket = params.get("ticket");
    const isSignup = params.get("signup") === "1" || query.get("signup") === "1";
    const isLink = !isSignup && (params.get("link") === "1" || query.get("link") === "1");
    window.history.replaceState(null, "", `${window.location.pathname}${isSignup ? "?signup=1" : ""}`);

    const session = captureBrowserSession();
    void (async () => {
      const flow = (hosted || ticket) && consumeGoogleBrowserFlow(isSignup ? "signup" : isLink ? "link" : "login");
      if (isSignup) {
        const path = flow ? billingIntentHref("/signup", flow.billingIntent) : "/signup";
        setBack({ href: signupHref(path), label: "Back to create account" });
      } else if (isLink) {
        setBack({ href: "/security", label: "Back to Security" });
      }
      if (!flow) throw new Error(isSignup ? "Your Google signup expired. Please try again." : "Your Google sign-in expired. Please try again.");
      const input = { ...(ticket && { ticket }), verifier: flow.verifier };
      const credentials = hosted ? "include" : "same-origin";
      if (isSignup) {
        setSignup({ input, credentials, billingIntent: flow.billingIntent, session });
        return;
      }
      if (isLink) {
        await api.post("/api/v1/auth/google/link/complete", input, { credentials });
        assertBrowserSessionCurrent(session);
        router.replace("/security?google=connected");
        return;
      }
      const result = await api.post<AuthTokens | GoogleTwoFactor>("/api/v1/auth/google/complete", input, { auth: false, credentials });
      assertBrowserSessionCurrent(session);
      if ("pendingToken" in result) {
        await saveGoogleTwoFactor(result, flow.billingIntent, flow.inboxRequested, session);
        assertBrowserSessionCurrent(session);
        router.replace("/login/2fa");
        return;
      }
      navigatePlatform(await completeGoogleSession(result, flow.billingIntent, flow.inboxRequested, session), router.replace);
    })().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Google sign-in could not be completed.");
    });
  }, [router]);

  async function completeSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const company = companyName.trim();
    if (!signup || !company || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    let created = false;
    try {
      const { billingIntent, credentials, input, session } = signup;
      assertBrowserSessionCurrent(session);
      const tokens = await api.post<AuthTokens>("/api/v1/auth/google/signup/complete", {
        ...input, companyName: company,
        ...(billingIntent.billing && billingIntent.plan ? { selectedPlanName: billingIntent.plan } : {}),
      }, { auth: false, credentials });
      assertBrowserSessionCurrent(session);
      created = true;
      setSignup(null);
      navigatePlatform(await completeGoogleSession(tokens, billingIntent, undefined, session), router.replace);
    } catch (err) {
      if (err instanceof ApiClientError && [401, 403, 409].includes(err.status)) {
        setSignup(null);
      }
      if (created || (err instanceof ApiClientError && err.status === 409)) {
        setExistingAccountHref(loginHref(billingIntentHref("/login", signup.billingIntent)));
      }
      setError(created
        ? "Your account was created. Sign in with Google to continue."
        : err instanceof Error ? err.message : "Google signup could not be completed.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      {signup ? (
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Finish creating your account</h1>
          <p className="mt-2 text-sm text-slate-600">Enter your company name to set up your Nexa Flow account.</p>
          {signup.billingIntent.plan && <p className="mt-2 text-sm text-slate-600">Selected plan: {signup.billingIntent.plan}</p>}
          <form onSubmit={completeSignup} className="mt-5 space-y-4">
            <label className="block text-sm font-medium text-slate-700" htmlFor="google-signup-company">Company name</label>
            <input id="google-signup-company" autoComplete="organization" required maxLength={120}
              value={companyName} onChange={(event) => setCompanyName(event.target.value)}
              readOnly={busy} className="block w-full rounded-md border border-slate-300 px-3 py-2 text-base" />
            {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy || !companyName.trim()}
              className="w-full rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {busy ? "Creating account…" : "Create account"}
            </button>
          </form>
          <a href={back.href} className="mt-4 inline-block text-sm font-semibold text-emerald-800 underline">{back.label}</a>
        </div>
      ) : error ? (
        <div role="alert" className="max-w-sm rounded-md border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-700">
          {error}{" "}
          {existingAccountHref && <a href={existingAccountHref} className="font-semibold underline">Sign in</a>}
          {existingAccountHref && " · "}
          <a href={back.href} className="font-semibold underline">{back.label}</a>
        </div>
      ) : (
        <div role="status" className="text-sm text-slate-500">Completing Google sign-in…</div>
      )}
    </div>
  );
}
