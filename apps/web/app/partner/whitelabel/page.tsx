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

interface Branding {
  id: string;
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
  PENDING_DNS: { label: "Pending DNS", cls: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  DNS_FOUND: { label: "DNS found", cls: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  TXT_VERIFIED: { label: "TXT verified", cls: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  SSL_PENDING: { label: "SSL pending", cls: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  SSL_ACTIVE: { label: "SSL active", cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
  LIVE: { label: "Live", cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
  FAILED: { label: "Failed", cls: "text-rose-400 bg-rose-500/10 border-rose-500/20" },
  SUSPENDED: { label: "Suspended", cls: "text-rose-400 bg-rose-500/10 border-rose-500/20" },
};

export default function WhitelabelPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });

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
    try {
      const data = await api.get<DomainSummary[]>("/api/v1/domains?portalType=PARTNER");
      setDomains(data);
    } catch {
      // Non-fatal — the summary card just shows "unable to load" and the
      // operator can still use the /domains link.
      setDomains(null);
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
    if (!user) return;
    void refreshBranding();
    void refreshDomains();
    void refreshEmailSender();
  }, [user]);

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
        setNotice("Domain verified — tenant transactional emails will now send from this address.");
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
    return <div className="p-10 text-center text-sm text-slate-500">Loading Configuration Panel…</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight text-white">White-label Setup &amp; Domains</h1>
        <p className="text-sm text-slate-400">
          Configure branding visuals, custom domains, and transactional emails for your customer portals.
        </p>
      </header>

      {notice && (
        <div className="mb-6 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-400">
          {notice}
        </div>
      )}
      {err && (
        <div className="mb-6 rounded-lg border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-400">
          {err}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2 mb-8">
        {/* Branding — real fields, real API */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md">
          <h2 className="text-base font-bold text-white mb-4">Branding</h2>

          <form onSubmit={saveBranding} className="space-y-4">
            <label className="block text-xs font-semibold text-slate-400">
              Logo URL
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://site.com/logo.png"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-400">
                Square logo URL (app icon)
                <input
                  type="url"
                  value={logoSquareUrl}
                  onChange={(e) => setLogoSquareUrl(e.target.value)}
                  placeholder="https://site.com/icon.png"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-400">
                Favicon URL
                <input
                  type="url"
                  value={faviconUrl}
                  onChange={(e) => setFaviconUrl(e.target.value)}
                  placeholder="https://site.com/favicon.ico"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-400">
                Primary color
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-8 w-10 shrink-0 cursor-pointer rounded border border-slate-700 bg-slate-950"
                  />
                  <input
                    type="text"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs font-mono text-slate-200 focus:outline-none"
                  />
                </div>
              </label>
              <label className="block text-xs font-semibold text-slate-400">
                Secondary color
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="h-8 w-10 shrink-0 cursor-pointer rounded border border-slate-700 bg-slate-950"
                  />
                  <input
                    type="text"
                    value={secondaryColor}
                    onChange={(e) => setSecondaryColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs font-mono text-slate-200 focus:outline-none"
                  />
                </div>
              </label>
              <label className="block text-xs font-semibold text-slate-400">
                Accent color
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="h-8 w-10 shrink-0 cursor-pointer rounded border border-slate-700 bg-slate-950"
                  />
                  <input
                    type="text"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs font-mono text-slate-200 focus:outline-none"
                  />
                </div>
              </label>
            </div>

            <label className="block text-xs font-semibold text-slate-400">
              Font family
              <input
                type="text"
                value={fontFamily}
                onChange={(e) => setFontFamily(e.target.value)}
                placeholder="Inter"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={brandingBusy}
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 disabled:opacity-50 transition-all duration-300"
            >
              {brandingBusy ? "Saving…" : "Save branding"}
            </button>
          </form>
        </section>

        {/* Live preview — reflects the current form state, not just the last save */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md">
          <h2 className="text-base font-bold text-white mb-4">Live preview</h2>
          <div
            className="overflow-hidden rounded-lg border"
            style={{ borderColor: secondaryColor, fontFamily }}
          >
            <div
              className="flex items-center justify-between px-4 py-3"
              style={{ backgroundColor: primaryColor }}
            >
              <div className="flex items-center gap-2">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="Logo preview" className="h-6 max-w-[8rem] object-contain" />
                ) : (
                  <span className="h-6 w-6 rounded bg-white/20" />
                )}
                <span className="text-sm font-semibold text-white">Customer Portal</span>
              </div>
              <span
                className="rounded-full px-3 py-1 text-[10px] font-semibold text-white"
                style={{ backgroundColor: accentColor }}
              >
                Upgrade
              </span>
            </div>
            <div className="space-y-2 p-4" style={{ backgroundColor: "#ffffff" }}>
              <div className="h-2.5 w-3/4 rounded" style={{ backgroundColor: secondaryColor }} />
              <div className="h-2.5 w-1/2 rounded" style={{ backgroundColor: secondaryColor }} />
              <button
                type="button"
                className="mt-2 rounded px-3 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: primaryColor }}
              >
                Primary action
              </button>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-slate-500">
            Updates as you edit the form above — save to apply it to your live customer portals.
          </p>
        </section>
      </div>

      <PublicProfileForm />

      <PartnerSmtpForm />

      {/* Domains — real summary + link to the full add/verify flow */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md mb-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">Custom domains</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Real CNAME/TXT verification + Cloudflare SSL provisioning.
            </p>
          </div>
          <Link
            href="/domains"
            className="rounded-lg border border-indigo-500/30 bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-400 hover:bg-indigo-600/40"
          >
            Manage domains →
          </Link>
        </div>

        {domains === null ? (
          <p className="text-xs text-slate-500">Unable to load domains right now.</p>
        ) : domains.length === 0 ? (
          <p className="text-xs text-slate-500">
            No custom domain configured yet. Add one from the domains page.
          </p>
        ) : (
          <ul className="space-y-2">
            {domains.map((d) => {
              const s = DOMAIN_STATUS_LABEL[d.status] ?? {
                label: d.status,
                cls: "text-slate-400 bg-slate-500/10 border-slate-500/20",
              };
              return (
                <li
                  key={d.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2"
                >
                  <span className="font-mono text-xs text-slate-200">
                    {d.domain}
                    {d.isPrimary && <span className="ml-2 text-[10px] text-slate-500">(primary)</span>}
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
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md mb-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Transactional SMTP Email Sender</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Send notifications and receipts to your clients using your custom domain SMTP hooks.
            </p>
          </div>
          {sender?.emailDomainVerifiedAt && (
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[9px] font-semibold text-emerald-400 border border-emerald-500/20 uppercase tracking-wide">
              VERIFIED
            </span>
          )}
        </div>

        <form onSubmit={saveEmailSender} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-400">
              Sender Email Address
              <input
                required
                type="email"
                value={draftAddress}
                onChange={(e) => setDraftAddress(e.target.value)}
                placeholder="notifications@yourdomain.com"
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-400">
              Sender Display Name
              <input
                required
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Acme Billing Desk"
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-indigo-500 disabled:opacity-50"
            >
              Save Email Settings
            </button>
            <button
              type="button"
              onClick={runVerify}
              disabled={busy || !draftAddress.includes("@")}
              className="rounded-lg border border-slate-700 bg-slate-950/40 px-4 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-900/60 disabled:opacity-50"
            >
              Verify SPF/DKIM DNS Pointer Check
            </button>
          </div>
        </form>

        {check && (
          <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-xs">
            <div className="font-semibold text-white">DNS Records Verification Results: {check.domain}</div>
            <div className="grid gap-2 sm:grid-cols-3">
              <span className={`rounded px-2.5 py-1 text-center font-medium ${check.spfPresent ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-rose-500/10 text-rose-400 border border-rose-500/20"}`}>
                SPF: {check.spfPresent ? "✓ Present" : "✗ Missing"}
              </span>
              <span className={`rounded px-2.5 py-1 text-center font-medium ${check.dkimPresent ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-rose-500/10 text-rose-400 border border-rose-500/20"}`}>
                DKIM: {check.dkimPresent ? "✓ Verified" : "✗ Stale"}
              </span>
              <span className="rounded px-2.5 py-1 text-center font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                DMARC: Optional
              </span>
            </div>
          </div>
        )}
      </section>
    </PartnerShell>
  );
}
