"use client";

// White-label branding + domain + transactional-email settings.
//
// The branding section used to be a pure localStorage mock with field
// names that didn't match the real API (brandName/customLogoUrl/
// mappedDomain vs the backend's logoUrl/primaryColor/secondaryColor/...).
// It's now wired to the real endpoints in whitelabel.routes.ts:
//   GET/PUT /api/v1/partner/whitelabel  — logo/colors/font/custom CSS
// The domain section used to "verify" via a setTimeout that always
// succeeded. Real domain verification (CNAME + TXT + Cloudflare SSL) is
// a whole existing feature at /domains — this page now shows a live
// summary of this tenant's domains and links there instead of
// duplicating that flow.

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";
import { PublicProfileForm } from "../../../src/components/partner/PublicProfileForm";
import { PartnerSmtpForm } from "../../../src/components/partner/PartnerSmtpForm";
import { WhiteLabelLaunch, type WhiteLabelPartnerPlan } from "../../../src/components/partner/WhiteLabelLaunch";

interface Branding {
  id: string;
  brandName?: string | null;
  logoUrl: string | null;
  logoSquareUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  fontUrl: string | null;
  customCss: string | null;
}

interface DomainSummary {
  id: string;
  domain: string;
  portalType: string;
  status: string;
  isPrimary: boolean;
}

interface EmailSender {
  emailFromAddress: string | null;
  emailFromName: string | null;
  emailDomainVerifiedAt: string | null;
  emailDomainLastError: string | null;
}

interface DomainCheckResult {
  domain: string;
  spfPresent: boolean;
  dkimPresent: boolean;
  dmarcPresent: boolean;
  includeSeen: string[];
  verified: boolean;
  errors: string[];
}

const DOMAIN_STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  PENDING_DNS: { label: "Pending DNS", cls: "text-[var(--nx-text)] bg-[var(--nx-warning-soft)] border-[var(--nx-border)]" },
  DNS_FOUND: { label: "DNS found", cls: "text-[var(--nx-text)] bg-[var(--nx-warning-soft)] border-[var(--nx-border)]" },
  TXT_VERIFIED: { label: "TXT verified", cls: "text-[var(--nx-text)] bg-[var(--nx-warning-soft)] border-[var(--nx-border)]" },
  SSL_PENDING: { label: "SSL pending", cls: "text-[var(--nx-text)] bg-[var(--nx-warning-soft)] border-[var(--nx-border)]" },
  SSL_ACTIVE: { label: "SSL active", cls: "text-[var(--ag-green-strong)] bg-[var(--nx-live-soft)] border-[var(--nx-border)]" },
  LIVE: { label: "Live", cls: "text-[var(--ag-green-strong)] bg-[var(--nx-live-soft)] border-[var(--nx-border)]" },
  FAILED: { label: "Failed", cls: "text-[var(--nx-text)] bg-[var(--nx-warning-soft)] border-[var(--nx-border)]" },
  SUSPENDED: { label: "Suspended", cls: "text-[var(--nx-text)] bg-[var(--nx-warning-soft)] border-[var(--nx-border)]" },
};

function previewTextColor(hex: string): string {
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return "#17171f";
  const digits = hex.slice(1);
  const pairs = digits.length === 3
    ? Array.from(digits, (digit) => digit.repeat(2))
    : [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)];
  const [r, g, b] = pairs.map((pair) => {
    const channel = Number.parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

export default function WhitelabelPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });

  const tenantId = user?.tenantId;
  const isOwner = !user?.partnerRole || user.partnerRole === "OWNER";
  const [planStatus, setPlanStatus] = useState<{ tenantId: string; data: WhiteLabelPartnerPlan } | null>(null);
  const [failedPlanTenantId, setFailedPlanTenantId] = useState<string | null>(null);
  const [planRequest, setPlanRequest] = useState(0);
  const plan = planStatus?.tenantId === tenantId ? planStatus?.data : undefined;
  const firstPaymentRequired = plan?.tierFee?.firstPaymentRequired === true;
  const canConfigure = !isOwner || Boolean(plan && !firstPaymentRequired);

  // Branding — draft mirrors the loaded record; only sent fields change.
  const [branding, setBranding] = useState<Branding | null>(null);
  const [logoUrl, setLogoUrl] = useState("");
  const [logoSquareUrl, setLogoSquareUrl] = useState("");
  const [faviconUrl, setFaviconUrl] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#0066cc");
  const [secondaryColor, setSecondaryColor] = useState("#f0f0f0");
  const [accentColor, setAccentColor] = useState("#ff6600");
  const [fontFamily, setFontFamily] = useState("Inter");
  const [brandingBusy, setBrandingBusy] = useState(false);

  // Domains — read-only summary; full add/verify flow lives at /domains.
  const [domains, setDomains] = useState<DomainSummary[] | null>(null);
  const [domainLoad, setDomainLoad] = useState<"loading" | "ready" | "error">("loading");

  // Email sender (already real — unchanged).
  const [sender, setSender] = useState<EmailSender | null>(null);
  const [draftAddress, setDraftAddress] = useState("");
  const [draftName, setDraftName] = useState("");

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [check, setCheck] = useState<DomainCheckResult | null>(null);

  async function refreshBranding() {
    try {
      const data = await api.get<Branding>("/api/v1/partner/whitelabel");
      setBranding(data);
      setLogoUrl(data.logoUrl ?? "");
      setLogoSquareUrl(data.logoSquareUrl ?? "");
      setFaviconUrl(data.faviconUrl ?? "");
      setPrimaryColor(data.primaryColor);
      setSecondaryColor(data.secondaryColor);
      setAccentColor(data.accentColor);
      setFontFamily(data.fontFamily);
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to load branding: ${e.message}`
          : "Failed to load branding.",
      );
    }
  }

  async function refreshDomains() {
    setDomainLoad("loading");
    try {
      const data = await api.get<DomainSummary[]>("/api/v1/domains");
      setDomains(data);
      setDomainLoad("ready");
    } catch {
      setDomainLoad("error");
    }
  }

  async function refreshEmailSender() {
    try {
      const data = await api.get<EmailSender>("/api/v1/partner/whitelabel/email-sender");
      setSender(data);
      setDraftAddress(data.emailFromAddress ?? "");
      setDraftName(data.emailFromName ?? "");
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to load email sender settings: ${e.message}`
          : "Failed to load email sender settings.",
      );
      setSender(null);
      setDraftAddress("");
      setDraftName("");
    }
  }

  useEffect(() => {
    if (!tenantId || !isOwner) return;
    const controller = new AbortController();
    void api.get<WhiteLabelPartnerPlan>("/api/v1/partner/program", { signal: controller.signal })
      .then((data) => setPlanStatus({ tenantId, data }))
      .catch(() => {
        if (!controller.signal.aborted) setFailedPlanTenantId(tenantId);
      });
    return () => controller.abort();
  }, [isOwner, tenantId, planRequest]);

  useEffect(() => {
    if (!user || !canConfigure) return;
    void refreshBranding();
    void refreshDomains();
    void refreshEmailSender();
  }, [user, canConfigure]);

  async function saveBranding(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBrandingBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const updated = await api.put<Branding>("/api/v1/partner/whitelabel", {
        logoUrl: logoUrl.trim() || undefined,
        logoSquareUrl: logoSquareUrl.trim() || undefined,
        faviconUrl: faviconUrl.trim() || undefined,
        primaryColor,
        secondaryColor,
        accentColor,
        fontFamily: fontFamily.trim() || undefined,
      });
      setBranding(updated);
      setNotice("Branding saved. Your customer portals pick up the new colors/logo immediately.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save branding.");
    } finally {
      setBrandingBusy(false);
    }
  }

  async function saveEmailSender(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setNotice(null);
    setCheck(null);
    try {
      const data = await api.patch<EmailSender>("/api/v1/partner/whitelabel/email-sender", {
        emailFromAddress: draftAddress.trim() || null,
        emailFromName: draftName.trim() || null,
      });
      setSender(data);
      setNotice("Sender saved. Run verification check to confirm DNS SPF/DKIM records.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save email sender.");
    } finally {
      setBusy(false);
    }
  }

  async function runVerify() {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<DomainCheckResult>(
        "/api/v1/partner/whitelabel/email-sender/verify",
        {},
      );
      setCheck(result);
      if (result.verified) {
        setNotice("Sender domain verified.");
        await refreshEmailSender();
      } else {
        setErr("Verification failed. Check SPF/DKIM record setups.");
      }
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Verification request failed: ${e.message}`
          : "Verification request failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-center text-sm text-[var(--nx-muted)]">Loading Configuration Panel…</div>;
  }

  const senderHasEdits = (sender?.emailFromAddress ?? "") !== draftAddress.trim() ||
    (sender?.emailFromName ?? "") !== draftName.trim();

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="nx-surface mb-5 flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">White-label setup and domains</h1>
          <p className="mt-1.5 text-sm leading-6 text-[var(--nx-muted)]">
            Set up your customer-facing brand, website and email.
          </p>
        </div>
        {canConfigure && (
          <div className="flex flex-wrap gap-2">
            <a href="#white-label-launch" className="nx-workspace-button min-h-11 px-4">DNS instructions and setup status</a>
            <Link href="/partner/domains" className="nx-workspace-button min-h-11 px-4">Domain health</Link>
            <a href="#partner-smtp" className="nx-workspace-button min-h-11 px-4">Email server and notifications</a>
          </div>
        )}
      </header>

      {notice && (
        <div role="status" className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">
          {notice}
        </div>
      )}
      {err && (
        <div role="alert" className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {err}
        </div>
      )}

      {isOwner && !plan && (
        failedPlanTenantId === tenantId ? (
          <div className="nx-surface mb-6 flex flex-wrap items-center gap-3 p-4">
            <p role="alert" className="text-sm">Your Partner plan could not load.</p>
            <button type="button" className="nx-workspace-button min-h-11 px-4" onClick={() => {
              setFailedPlanTenantId(null);
              setPlanRequest((request) => request + 1);
            }}>Retry</button>
            <Link href="/partner/plan" className="nx-workspace-button min-h-11 px-4">Partner plan</Link>
          </div>
        ) : <p role="status" className="mb-6 text-sm text-[var(--nx-muted)]">Loading Partner plan…</p>
      )}

      {canConfigure && <div className="grid gap-6 lg:grid-cols-2 mb-8">
        {/* Branding — real fields, real API */}
        <section className="nx-surface p-4 sm:p-6">
          <h2 className="text-base font-semibold text-[var(--nx-text)] mb-4">Branding</h2>

          <form onSubmit={saveBranding} className="space-y-4">
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">
              Logo URL
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://site.com/logo.png"
                className="nx-input mt-1 min-h-10"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Square logo URL (app icon)
                <input
                  type="url"
                  value={logoSquareUrl}
                  onChange={(e) => setLogoSquareUrl(e.target.value)}
                  placeholder="https://site.com/icon.png"
                  className="nx-input mt-1 min-h-10"
                />
              </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Favicon URL
                <input
                  type="url"
                  value={faviconUrl}
                  onChange={(e) => setFaviconUrl(e.target.value)}
                  placeholder="https://site.com/favicon.ico"
                  className="nx-input mt-1 min-h-10"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Primary color
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Choose primary color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-10 w-10 shrink-0 cursor-pointer rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]"
                  />
                  <input
                    type="text"
                    aria-label="Primary color hex value"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="nx-input min-h-10 min-w-0 font-mono"
                  />
                </div>
              </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Secondary color
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Choose secondary color"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="h-10 w-10 shrink-0 cursor-pointer rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]"
                  />
                  <input
                    type="text"
                    aria-label="Secondary color hex value"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="nx-input min-h-10 min-w-0 font-mono"
                  />
                </div>
              </label>
              <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                Accent color
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Choose accent color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="h-10 w-10 shrink-0 cursor-pointer rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]"
                  />
                  <input
                    type="text"
                    aria-label="Accent color hex value"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="nx-input min-h-10 min-w-0 font-mono"
                  />
                </div>
              </label>
            </div>

            <label className="block text-xs font-semibold text-[var(--nx-muted)]">
              Font family
              <input
                type="text"
                value={fontFamily}
                onChange={(e) => setFontFamily(e.target.value)}
                placeholder="Inter"
                className="nx-input mt-1 min-h-10"
              />
            </label>

            <button
              type="submit"
              disabled={!branding || brandingBusy}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 w-full font-semibold"
            >
              {brandingBusy ? "Saving…" : "Save branding"}
            </button>
          </form>
        </section>

        {/* Live preview — reflects the current form state, not just the last save */}
        <section className="nx-surface p-4 sm:p-6">
          <h2 className="text-base font-semibold text-[var(--nx-text)] mb-4">Live preview</h2>
          <div
            className="overflow-hidden rounded-lg border"
            style={{ borderColor: secondaryColor, fontFamily }}
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3" style={{ backgroundColor: primaryColor, color: previewTextColor(primaryColor) }}>
              <div className="flex items-center gap-2">
                {logoUrl ? (
                  <img src={logoUrl} alt="Logo preview" className="h-6 max-w-[8rem] object-contain" />
                ) : (
                  <span className="h-6 w-6 rounded bg-white/20" />
                )}
                <span className="text-sm font-semibold">Customer Portal</span>
              </div>
              <span
                className="rounded-full px-3 py-1 text-[10px] font-semibold"
                style={{ backgroundColor: accentColor, color: previewTextColor(accentColor) }}
              >
                Upgrade
              </span>
            </div>
            <div className="space-y-2 p-4" style={{ backgroundColor: "#ffffff" }}>
              <div className="h-2.5 w-3/4 rounded" style={{ backgroundColor: secondaryColor }} />
              <div className="h-2.5 w-1/2 rounded" style={{ backgroundColor: secondaryColor }} />
              <span className="mt-2 inline-block rounded px-3 py-1.5 text-xs font-semibold" style={{ backgroundColor: primaryColor, color: previewTextColor(primaryColor) }}>
                Primary action
              </span>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-[var(--nx-muted)]">
            Updates as you edit the form above — save to apply it to your live customer portals.
          </p>
        </section>
      </div>}

      {tenantId && isOwner && plan && (
        <WhiteLabelLaunch
          key={tenantId}
          tenantId={tenantId}
          initialPlan={plan}
          initialBrandName={branding?.brandName ?? ""}
          branding={{
            logoUrl: logoUrl.trim() || undefined,
            logoSquareUrl: logoSquareUrl.trim() || undefined,
            faviconUrl: faviconUrl.trim() || undefined,
            primaryColor,
            secondaryColor,
            accentColor,
            fontFamily: fontFamily.trim() || undefined,
          }}
          disabled={brandingBusy || (!branding && !firstPaymentRequired)}
          onSave={(brandName, paidUntil) => {
            if (brandName !== undefined) setBranding((current) => current && { ...current, brandName });
            if (firstPaymentRequired && paidUntil) {
              setPlanStatus((current) => {
                const fee = current?.data.tierFee;
                if (!current || current.tenantId !== tenantId || !fee) return current;
                return {
                  tenantId,
                  data: {
                    ...current.data,
                    tierFee: { ...fee, firstPaymentRequired: false, overdue: false, canPay: false, paidUntil },
                  },
                };
              });
            } else {
              void refreshDomains();
            }
          }}
        />
      )}

      {canConfigure && <>
      <PublicProfileForm brandName={branding?.brandName} onSave={(brandName) => setBranding((current) => current && { ...current, brandName })} />

      <PartnerSmtpForm />

      {/* Domains — real summary + link to the full add/verify flow */}
      <section aria-labelledby="white-label-domains-heading" className="nx-surface mb-6 p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="white-label-domains-heading" className="text-base font-semibold text-[var(--nx-text)]">Custom domains</h2>
            <p className="mt-0.5 text-xs text-[var(--nx-muted)]">
              DNS and SSL status for your portals.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/partner/domains" className="nx-button nx-button-secondary nx-header-action">Domain health</Link>
            <Link href="/domains" className="nx-button nx-button-secondary nx-header-action">Manage domains</Link>
          </div>
        </div>

        {domainLoad === "loading" ? (
          <p role="status" className="text-sm text-[var(--nx-muted)]">Loading domains…</p>
        ) : domainLoad === "error" ? (
          <div>
            <p role="alert" className="text-sm text-rose-700">Domains could not load.</p>
            <button type="button" onClick={() => void refreshDomains()} className="mt-2 text-sm font-semibold text-emerald-700 underline">Retry loading domains</button>
          </div>
        ) : !domains?.length ? (
          <p className="text-xs text-[var(--nx-muted)]">
            No custom domains yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {domains.map((d) => {
              const s = DOMAIN_STATUS_LABEL[d.status] ?? {
                label: d.status,
                cls: "text-[var(--nx-muted)] bg-[var(--nx-surface-raised)] border-[var(--nx-border)]",
              };
              return (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2"
                >
                  <span className="break-all font-mono text-xs text-[var(--nx-text)]">
                    {d.domain}
                    <span className="ml-2 text-[10px] capitalize text-[var(--nx-muted)]">{d.portalType?.toLowerCase() ?? "portal"}{d.isPrimary ? " · primary" : ""}</span>
                  </span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${s.cls}`}>
                    {s.label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Transactional email sender configuration card (already real — unchanged) */}
      <section className="nx-surface p-4 sm:p-6 mb-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--nx-text)]">Transactional SMTP Email Sender</h2>
            <p className="mt-0.5 text-xs text-[var(--nx-muted)]">
              Send notifications and receipts to your clients using your custom domain SMTP hooks.
            </p>
          </div>
          {sender?.emailDomainVerifiedAt && (
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[9px] font-semibold text-emerald-800 border border-emerald-500/20 uppercase tracking-wide">
              VERIFIED
            </span>
          )}
        </div>

        <form onSubmit={saveEmailSender} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">
              Sender Email Address
              <input
                required
                type="email"
                value={draftAddress}
                onChange={(e) => setDraftAddress(e.target.value)}
                placeholder="notifications@yourdomain.com"
                className="nx-input mt-1 min-h-10 font-mono"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">
              Sender Display Name
              <input
                required
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Acme Billing Desk"
                className="nx-input mt-1 min-h-10"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--nx-border)] pt-4">
            <button
              type="submit"
              disabled={busy || !sender || !senderHasEdits}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 font-semibold"
            >
              Save Email Settings
            </button>
            <button
              type="button"
              onClick={runVerify}
              disabled={busy || !sender?.emailFromAddress || senderHasEdits}
              className="nx-button nx-button-secondary nx-header-action"
            >
              Verify sender DNS
            </button>
          </div>
        </form>

        {check && (
          <div className="mt-4 space-y-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-xs">
            <div className="font-semibold text-[var(--nx-text)]">DNS records for {check.domain}</div>
            <div className="grid gap-2 sm:grid-cols-3">
              <span className={`rounded px-2.5 py-1 text-center font-medium ${check.spfPresent ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"}`}>
                SPF: {check.spfPresent ? "✓ Present" : "✗ Missing"}
              </span>
              <span className={`rounded px-2.5 py-1 text-center font-medium ${check.dkimPresent ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"}`}>
                DKIM: {check.dkimPresent ? "✓ Verified" : "✗ Stale"}
              </span>
              <span className="rounded px-2.5 py-1 text-center font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                DMARC: {check.dmarcPresent ? "Present" : "Missing (optional)"}
              </span>
            </div>
            {check.errors.length > 0 && <ul className="list-disc space-y-1 pl-4 text-rose-700">{check.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
          </div>
        )}
      </section>
      </>}
    </PartnerShell>
  );
}
