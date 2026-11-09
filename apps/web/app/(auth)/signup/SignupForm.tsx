"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { signup, ApiClientError } from "../../../src/lib/api";
import {
  billingIntentHref,
  type BillingIntent,
} from "../../../src/lib/billingIntent";
import { useI18n } from "../../../src/i18n/I18nProvider";

export function SignupForm({ billingIntent }: { billingIntent: BillingIntent }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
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
            href={billingIntentHref("/login", billingIntent)}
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
      <h1 className="text-xl font-semibold">{t("auth.signup.title")}</h1>
      <p className="mt-2 text-sm leading-6 text-[#526053]">{t("auth.signup.subtitle")}</p>
      {billingIntent.billing && (
        <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {billingIntent.plan
            ? t("auth.signup.selectedPlanNamed", { plan: billingIntent.plan })
            : t("auth.signup.selectedPlan")}
        </div>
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
          <input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            aria-describedby="signup-password-hint"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 block w-full px-3 py-2.5 text-base sm:text-sm"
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

      <p className="mt-6 flex flex-wrap items-center justify-center gap-x-2 border-t border-[#e0e7d9] pt-4 text-center text-sm text-[#526053]">
        <span>{t("auth.signup.haveAccount")}</span>
        <Link
          href={billingIntentHref("/login", billingIntent)}
          className="inline-flex min-h-9 items-center underline underline-offset-4"
        >
          {t("auth.login.title")}
        </Link>
      </p>
    </>
  );
}
