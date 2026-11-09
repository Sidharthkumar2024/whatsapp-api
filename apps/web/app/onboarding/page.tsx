"use client";

// Onboarding wizard — guided activation flow for new tenants.
//
// Server computes the 8-step checklist from existing tables, so the
// page is a thin renderer: poll status, show progress, link to the
// page that owns each step. When all 8 are done, the page swaps to
// a "you're all set" celebration card with shortcuts to the most
// useful surfaces.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, RefreshCw, Sparkles } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";

type StepKey =
  | "complete_profile"
  | "connect_whatsapp"
  | "import_contacts"
  | "create_template"
  | "invite_team"
  | "create_automation"
  | "create_campaign"
  | "send_message";

interface OnboardingStep {
  key: StepKey;
  title: string;
  description: string;
  ctaHref: string;
  ctaLabel: string;
  done: boolean;
  detail: string | null;
}

interface OnboardingProfile {
  complete: boolean;
  name: string;
  website: string | null;
  industry: string | null;
  referralSource: string | null;
  country: string | null;
}

interface OnboardingStatus {
  steps: OnboardingStep[];
  completedSteps: number;
  totalSteps: number;
  completed: boolean;
  profile: OnboardingProfile;
}

export default function OnboardingPage() {
  const { t } = useI18n();
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [editingProfile, setEditingProfile] = useState(false);
  const statusRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    statusRequest.current?.abort();
    const request = new AbortController();
    statusRequest.current = request;
    setRefreshing(true);
    try {
      const data = await api.get<OnboardingStatus>(
        "/api/v1/onboarding/status",
        { signal: request.signal },
      );
      if (!request.signal.aborted) {
        setStatus(data);
        setErr(null);
      }
    } catch (e) {
      if (!request.signal.aborted) {
        setErr(e instanceof ApiClientError ? e.message : t("onboarding.statusLoadFailed"));
      }
    } finally {
      if (!request.signal.aborted) setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    if (!user?.id) return;
    void refresh();
    return () => statusRequest.current?.abort();
  }, [refresh, user?.id, user?.tenantId]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;
  }

  const progressPct = status
    ? Math.round((status.completedSteps / status.totalSteps) * 100)
    : 0;
  const canEditProfile = user.role === "BUSINESS_ADMIN";
  const showIntake = canEditProfile && status && (!status.profile.complete || editingProfile);

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-7 overflow-hidden rounded-[22px] border border-[#dedee8] bg-[linear-gradient(120deg,#17171f,#312c70)] p-6 text-white shadow-[0_20px_60px_rgba(35,31,90,.16)] sm:p-8">
        <div className="nx-mono flex items-center gap-2 text-[9px] font-semibold text-[#b9b4ff]">
          <Sparkles className="h-3.5 w-3.5" /> Guided activation
        </div>
        <h1 className="nx-display mt-3 text-3xl text-white">
          {t("onboarding.title")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#c9c8d4]">
          {t("onboarding.subtitle")}
        </p>
      </header>

      {err && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <p role="alert">{err}</p>
          <button type="button" disabled={refreshing} onClick={() => void refresh()} className="font-semibold underline disabled:opacity-50">
            {t("onboarding.refresh")}
          </button>
        </div>
      )}

      {!status && !err && <p role="status" className="text-sm text-slate-500">{t("common.loading")}</p>}

      {showIntake && (
        <IntakeWizard
          initial={status.profile}
          onCancel={editingProfile ? () => setEditingProfile(false) : undefined}
          onDone={(savedStatus) => {
            statusRequest.current?.abort();
            setStatus(savedStatus);
            setErr(null);
            setRefreshing(false);
            setEditingProfile(false);
          }}
        />
      )}

      {status && !showIntake && (
        <>
          {/* Progress bar */}
          <div className="mb-6 rounded-[18px] border border-[#e4e4eb] bg-white p-5 shadow-[0_1px_2px_rgba(18,18,26,.03)]">
            <div className="flex items-center justify-between text-sm font-medium text-slate-700">
              <span>
                {t("onboarding.progress", {
                  done: status.completedSteps,
                  total: status.totalSteps,
                })}
              </span>
              <span className="nx-mono text-[10px] font-semibold text-[#5c52d6]">
                {progressPct}%
              </span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#5c52d6,#159669)] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {!status.completed && !err && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void refresh()}
                className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#5147c3] hover:text-[#3d349b] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t("onboarding.refresh")}
              </button>
            )}
            {status.completed && canEditProfile && (
              <button type="button" onClick={() => setEditingProfile(true)} className="mt-4 text-xs font-semibold text-[#5147c3] hover:underline">
                Review profile
              </button>
            )}
          </div>

          {/* Completion card or checklist */}
          {status.completed ? <CompletionCard /> : (
            <Checklist status={status} onEditProfile={canEditProfile ? () => setEditingProfile(true) : undefined} />
          )}
        </>
      )}
    </DashboardShell>
  );
}

function Checklist({ status, onEditProfile }: { status: OnboardingStatus; onEditProfile?: () => void }) {
  // Find the first incomplete step — that's the "current" one. The UI
  // gives it a distinct accent so the operator knows what to click.
  const currentIdx = status.steps.findIndex((s) => !s.done);

  return (
    <ol className="grid gap-3 md:grid-cols-2">
      {status.steps.map((step, i) => {
        const isCurrent = i === currentIdx;
        return (
          <li
            key={step.key}
            className={`rounded-[16px] border p-5 shadow-[0_1px_2px_rgba(18,18,26,.03)] transition ${
              step.done
                ? "border-[#ccecdf] bg-[#f3fbf7]"
                : isCurrent
                  ? "border-[#8b82ed] bg-white ring-4 ring-[#5c52d6]/10"
                  : "border-[#e4e4eb] bg-white"
            }`}
          >
            <div className="flex items-start gap-3">
              <StepBubble done={step.done} index={i + 1} />
              <div className="flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#17171f]">
                    {step.title}
                  </h3>
                  {step.detail && (
                    <span
                      className={`text-[10px] font-medium ${
                        step.done ? "text-[#0f7a57]" : "text-[#777783]"
                      }`}
                    >
                      {step.detail}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs leading-5 text-[#6c6c78]">{step.description}</p>
                {step.key === "complete_profile" ? onEditProfile && (
                  <button type="button" onClick={onEditProfile} className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#dcdce5] bg-white px-3 py-2 text-xs font-semibold text-[#555560] hover:bg-[#f7f7fa]">
                    {step.ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : <Link
                  href={step.ctaHref}
                  className={`mt-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    step.done
                      ? "border border-[#dcdce5] bg-white text-[#555560] hover:bg-[#f7f7fa]"
                      : "bg-[#17171f] text-white hover:bg-[#292934]"
                  }`}
                >
                  {step.ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
                </Link>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function StepBubble({ done, index }: { done: boolean; index: number }) {
  return (
    <div
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${
        done
          ? "bg-[#159669] text-white"
          : "border border-[#dcdce5] bg-[#f7f7fa] text-[#777783]"
      }`}
    >
      {done ? <Check className="h-4 w-4" /> : index}
    </div>
  );
}

function CompletionCard() {
  const { t } = useI18n();
  return (
    <div className="rounded-md border border-emerald-300 bg-emerald-50 p-6 text-center shadow-sm">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-2xl text-white">
        ✓
      </div>
      <h2 className="mt-3 text-lg font-semibold text-emerald-900">
        {t("onboarding.allSet")}
      </h2>
      <p className="mt-1 text-sm text-emerald-800">{t("onboarding.allSetBody")}</p>
      <div className="mt-5 grid gap-3 text-left sm:grid-cols-3">
        <Link
          href="/dashboard"
          className="rounded-md border border-emerald-300 bg-white p-3 text-sm hover:border-emerald-500"
        >
          <div className="font-semibold text-slate-900">{t("onboarding.openDashboard")}</div>
          <div className="mt-1 text-xs text-slate-600">
            {t("onboarding.openDashboardDesc")}
          </div>
        </Link>
        <Link
          href="/inbox"
          className="rounded-md border border-emerald-300 bg-white p-3 text-sm hover:border-emerald-500"
        >
          <div className="font-semibold text-slate-900">{t("onboarding.watchInbox")}</div>
          <div className="mt-1 text-xs text-slate-600">
            {t("onboarding.watchInboxDesc")}
          </div>
        </Link>
        <Link
          href="/campaigns"
          className="rounded-md border border-emerald-300 bg-white p-3 text-sm hover:border-emerald-500"
        >
          <div className="font-semibold text-slate-900">{t("onboarding.sendCampaign")}</div>
          <div className="mt-1 text-xs text-slate-600">
            {t("onboarding.sendCampaignDesc")}
          </div>
        </Link>
      </div>
    </div>
  );
}

// First-login intake wizard (reference parity): business profile → industry,
// then the checklist takes over once profile.complete flips true.
const intakeInput =
  "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";
const INTAKE_COUNTRIES = [
  "India",
  "United States",
  "United Kingdom",
  "UAE",
  "Australia",
  "Singapore",
  "Canada",
  "Other",
];
const INTAKE_REFERRALS = [
  "Google search",
  "Social media",
  "Friend or colleague",
  "YouTube",
  "Event / webinar",
  "Other",
];
const INTAKE_INDUSTRIES = [
  "Education",
  "Real Estate",
  "Travel",
  "Healthcare",
  "Finance",
  "Professional Services",
  "E-Commerce",
  "Automotive",
  "Other Industry",
];

function IntakeWizard({
  initial,
  onCancel,
  onDone,
}: {
  initial: OnboardingProfile;
  onCancel?: () => void;
  onDone: (status: OnboardingStatus) => void;
}) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState(initial.name ?? "");
  const [website, setWebsite] = useState(initial.website ?? "");
  const [country, setCountry] = useState(initial.country ?? "India");
  const [referral, setReferral] = useState(initial.referralSource ?? "");
  const [industry, setIndustry] = useState(initial.industry ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const canNext = name.trim().length > 0 && country.trim().length > 0;

  async function submit() {
    if (!industry) {
      setErr("Please pick an industry.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const status = await api.post<OnboardingStatus>("/api/v1/onboarding/profile", {
        businessName: name.trim(),
        website: website.trim(),
        country,
        referralSource: referral,
        industry,
      });
      onDone(status);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5 flex gap-1.5">
        <span className={`h-1.5 flex-1 rounded-full ${step >= 1 ? "bg-blue-600" : "bg-slate-200"}`} />
        <span className={`h-1.5 flex-1 rounded-full ${step >= 2 ? "bg-blue-600" : "bg-slate-200"}`} />
      </div>

      {err && (
        <div role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      {step === 1 ? (
        <>
          <h2 className="text-lg font-semibold text-slate-900">{onCancel ? "Review your business profile" : "Tell us about your business"}</h2>
          <div className="mt-4 space-y-3">
            <label className="block text-xs font-medium text-slate-600">
              Business name *
              <input
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter business name"
                className={intakeInput}
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Website (optional)
              <input
                value={website}
                maxLength={300}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://example.com"
                className={intakeInput}
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Where is your business located? *
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className={intakeInput}
              >
                {INTAKE_COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">
              How did you hear about us? (optional)
              <select
                value={referral}
                onChange={(e) => setReferral(e.target.value)}
                className={intakeInput}
              >
                <option value="">Select…</option>
                {INTAKE_REFERRALS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            {onCancel && <button type="button" onClick={onCancel} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">Cancel</button>}
            <button
              type="button"
              disabled={!canNext}
              onClick={() => setStep(2)}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 className="text-lg font-semibold text-slate-900">
            Almost there — what industry are you in?
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {INTAKE_INDUSTRIES.map((ind) => (
              <button
                key={ind}
                type="button"
                aria-pressed={industry === ind}
                disabled={busy}
                onClick={() => setIndustry(ind)}
                className={`rounded-lg border p-3 text-left text-sm transition ${
                  industry === ind
                    ? "border-blue-500 bg-blue-50 ring-1 ring-blue-300"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                {ind}
              </button>
            ))}
          </div>
          <div className="mt-6 flex justify-between">
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(1)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={busy || !industry}
              onClick={() => void submit()}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Saving…" : onCancel ? "Save profile" : "Finish setup"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
