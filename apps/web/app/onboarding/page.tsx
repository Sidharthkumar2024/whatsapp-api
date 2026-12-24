"use client";

// Onboarding wizard — guided activation flow for new tenants.
//
// Server computes the 8-step checklist from existing tables, so the
// page is a thin renderer: poll status, show progress, link to the
// page that owns each step. When all 8 are done, the page swaps to
// a "you're all set" celebration card with shortcuts to the most
// useful surfaces.

import Link from "next/link";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, RefreshCw } from "lucide-react";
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
    return <PortalLoading />;
  }

  const progressPct = status
    ? Math.round((status.completedSteps / status.totalSteps) * 100)
    : 0;
  const canEditProfile = user.role === "BUSINESS_ADMIN";
  const showIntake = canEditProfile && status && (!status.profile.complete || editingProfile);

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Business account setup</h1>
        {!showIntake && <Link href="/dashboard" className="nx-workspace-button min-h-10">Back to Home</Link>}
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
          <div className="nx-surface mb-5 p-5">
            <div className="flex items-center justify-between text-sm font-medium text-[var(--nx-text)]">
              <span>
                {t("onboarding.progress", {
                  done: status.completedSteps,
                  total: status.totalSteps,
                })}
              </span>
              <span className="text-xs font-semibold text-[var(--ag-green-strong)]">
                {progressPct}%
              </span>
            </div>
            <progress className="mt-3 h-2 w-full accent-emerald-600" aria-label="Setup progress" max={100} value={progressPct} />
            {!status.completed && !err && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void refresh()}
                className="nx-workspace-button mt-3 min-h-10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t("onboarding.refresh")}
              </button>
            )}
            {status.completed && canEditProfile && (
              <button type="button" onClick={() => setEditingProfile(true)} className="nx-workspace-button mt-3 min-h-10">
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
            className={`nx-surface p-5 ${isCurrent ? "ring-1 ring-[var(--nx-control-selected-border)]" : ""}`}
          >
            <div className="flex items-start gap-3">
              <StepBubble done={step.done} index={i + 1} />
              <div className="flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--nx-text)]">
                    {step.title}
                  </h3>
                  {step.detail && (
                    <span
                      className={`text-[10px] font-medium ${
                        step.done ? "text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)]"
                      }`}
                    >
                      {step.detail}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm leading-5 text-[var(--nx-muted)]">{step.description}</p>
                {step.key === "complete_profile" ? onEditProfile && (
                  <button type="button" onClick={onEditProfile} className="nx-workspace-button mt-4 min-h-10">
                    {step.ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : <Link
                  href={step.ctaHref}
                  className={`nx-workspace-button mt-4 min-h-11 ${isCurrent ? "nx-workspace-button-primary" : ""}`}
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
          : "border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
      }`}
    >
      {done ? <Check className="h-4 w-4" /> : index}
    </div>
  );
}

function CompletionCard() {
  const { t } = useI18n();
  return (
    <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-6 text-center shadow-sm">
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
          className="nx-workspace-button w-full min-w-0 flex-col items-start justify-start gap-0 rounded-xl px-4 py-3 text-start"
        >
          <div className="font-semibold text-slate-900">{t("onboarding.openDashboard")}</div>
          <div className="mt-1 text-xs text-slate-600">
            {t("onboarding.openDashboardDesc")}
          </div>
        </Link>
        <Link
          href="/inbox"
          className="nx-workspace-button w-full min-w-0 flex-col items-start justify-start gap-0 rounded-xl px-4 py-3 text-start"
        >
          <div className="font-semibold text-slate-900">{t("onboarding.watchInbox")}</div>
          <div className="mt-1 text-xs text-slate-600">
            {t("onboarding.watchInboxDesc")}
          </div>
        </Link>
        <Link
          href="/campaigns"
          className="nx-workspace-button w-full min-w-0 flex-col items-start justify-start gap-0 rounded-xl px-4 py-3 text-start"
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

const intakeInput = "nx-workspace-field mt-2 min-h-10 w-full";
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
  const [name, setName] = useState(initial.name ?? "");
  const [website, setWebsite] = useState(initial.website ?? "");
  const [country, setCountry] = useState(initial.country ?? "India");
  const [referral, setReferral] = useState(initial.referralSource ?? "");
  const [industry, setIndustry] = useState(initial.industry ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    if (busy || !name.trim() || !country) return;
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
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="nx-surface mx-auto max-w-3xl p-5 sm:p-7">
      <h2 className="text-lg font-semibold text-[var(--nx-text)]">{onCancel ? "Review your business profile" : "Tell us about your business"}</h2>
      {err && <p role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{err}</p>}
      <fieldset disabled={busy} className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-[var(--nx-text)]">
          Business name
          <input required value={name} maxLength={120} onChange={(event) => setName(event.target.value)} className={intakeInput} />
        </label>
        <label className="text-sm font-medium text-[var(--nx-text)]">
          Website (optional)
          <input value={website} maxLength={300} onChange={(event) => setWebsite(event.target.value)} placeholder="https://example.com" className={intakeInput} />
        </label>
        <label className="text-sm font-medium text-[var(--nx-text)]">
          Business location
          <select required value={country} onChange={(event) => setCountry(event.target.value)} className={`${intakeInput} nx-workspace-select`}>
            {country && !INTAKE_COUNTRIES.includes(country) && <option value={country}>{country}</option>}
            {INTAKE_COUNTRIES.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-[var(--nx-text)]">
          Industry (optional)
          <select value={industry} onChange={(event) => setIndustry(event.target.value)} className={`${intakeInput} nx-workspace-select`}>
            <option value="">Choose your industry</option>
            {industry && !INTAKE_INDUSTRIES.includes(industry) && <option value={industry}>{industry}</option>}
            {INTAKE_INDUSTRIES.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-[var(--nx-text)]">
          How did you hear about us? (optional)
          <select value={referral} onChange={(event) => setReferral(event.target.value)} className={`${intakeInput} nx-workspace-select`}>
            <option value="">Select an option</option>
            {referral && !INTAKE_REFERRALS.includes(referral) && <option value={referral}>{referral}</option>}
            {INTAKE_REFERRALS.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      </fieldset>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        {onCancel ? <button type="button" disabled={busy} onClick={onCancel} className="nx-workspace-button min-h-10">Cancel</button>
          : <Link href="/dashboard" className="nx-workspace-button min-h-10">Set up later</Link>}
        <button type="submit" disabled={busy || !name.trim() || !country} className="nx-workspace-button nx-workspace-button-primary min-h-10">
          {busy ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );
}
