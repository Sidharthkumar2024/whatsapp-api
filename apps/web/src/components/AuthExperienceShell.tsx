"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { api } from "../lib/api";
import { LEGAL_OPERATOR, PUBLIC_BRAND } from "../lib/brand";
import {
  authExperienceSlug,
  portalContentOrFallback,
  type PublicPortalContent,
} from "../lib/portalExperience";
import { PublicBrandLockup } from "./marketing/PublicBrandLockup";
import { ProductWorkspacePreview } from "./marketing/ProductWorkspacePreview";
import { safeHttpUrl, usePartnerPortal, type PartnerPortalBrand } from "../hooks/usePartnerPortal";
import styles from "./AuthExperienceShell.module.css";

/** The partner's logo, or its name, on its own custom domain. */
function PartnerLockup({ brand, dark = false }: { brand: PartnerPortalBrand; dark?: boolean }) {
  const logo = safeHttpUrl(dark ? brand.logoDarkUrl ?? brand.logoUrl : brand.logoUrl);
  return logo
    ? <img src={logo} alt={brand.name} className="h-10 w-auto max-w-[220px] object-contain" />
    : <span className={`text-lg font-extrabold tracking-tight ${dark ? "text-white" : "text-[#17271b]"}`}>{brand.name}</span>;
}

const FALLBACK: PublicPortalContent = {
  title: "Bring your team together on WhatsApp",
  excerpt:
    "Pick up where your team left off, follow up with customers, and manage campaigns in one place.",
  body: "Role-based account access and audit logs",
  publishedAt: null,
};

export function AuthExperienceShell({ children, homeHref }: { children: ReactNode; homeHref: string }) {
  const pathname = usePathname() ?? "/login";
  const slug = useMemo(() => authExperienceSlug(pathname), [pathname]);
  const [publishedContent, setPublishedContent] =
    useState<PublicPortalContent | null>(null);

  useEffect(() => {
    let alive = true;
    setPublishedContent(null);
    api
      .get<PublicPortalContent>(`/api/v1/public/cms/PAGE/${slug}`, {
        auth: false,
      })
      .then((content) => {
        if (alive) setPublishedContent(content);
      })
      .catch(() => {
        // Built-in copy keeps auth available before an operator publishes CMS copy.
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  const content = portalContentOrFallback(publishedContent, FALLBACK);
  // On a partner's custom domain everything platform-branded is swapped for the
  // partner's. Until the lookup answers, the logo spot stays empty so a partner
  // domain never flashes our brand.
  const portal = usePartnerPortal();
  const partner = portal?.found ? portal.brand : null;
  const lockup = (dark?: boolean) =>
    portal === null ? <span className="block h-10 w-40" aria-hidden="true" />
      : partner ? <PartnerLockup brand={partner} dark={dark} />
      : <PublicBrandLockup dark={dark} />;
  const brandLabel = partner?.name ?? PUBLIC_BRAND;
  useEffect(() => {
    // "Log in · <platform>" → "Log in · <partner>" on a partner's domain. Next
    // may set the title after this runs, so re-apply whenever it changes.
    if (!partner) return;
    const suffix = ` · ${partner.name}`;
    const apply = () => {
      if (!document.title.endsWith(suffix)) document.title = `${document.title.split(" · ")[0]}${suffix}`;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [partner, pathname]);
  const partnerPrivacy = safeHttpUrl(partner?.privacyUrl);
  const partnerTerms = safeHttpUrl(partner?.termsUrl);

  return (
    <div className={styles.shell}>
      <a href="#auth-main" className={styles.skip}>Skip to sign in or create an account</a>
      <div className={styles.frame}>
        <aside className={styles.story}>
          <div className={styles.brand}>
          {partner ? (
            <span className="relative inline-flex">{lockup()}</span>
          ) : (
            <Link href={homeHref} className="relative inline-flex rounded-xl" aria-label={`${brandLabel} home`}>
              {lockup()}
            </Link>
          )}
          </div>

          <div className={styles.storyCopy}>
            <p className={styles.eyebrow}>Your conversations. Your next step.</p>
            <p className={styles.storyTitle}>
              {content.title}
            </p>
            <p className={styles.storyDescription}>
              {content.excerpt}
            </p>
          </div>
          <div className={styles.preview}><ProductWorkspacePreview accent={partner?.primaryColor} /></div>

          <div className={styles.assurance}>
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
            {content.body}
          </div>
        </aside>

        <main id="auth-main" tabIndex={-1} className={styles.main}>
          <div className={styles.formWrap}>
            {partner ? (
              <span className={styles.mobileBrand}>{lockup()}</span>
            ) : (
              <Link href={homeHref} className={styles.mobileBrand} aria-label={`${brandLabel} home`}>
                {lockup()}
              </Link>
            )}
            <div className={`nx-auth-card ${styles.card}`}>
              {children}
            </div>
            <footer className={styles.footer}>
              {partner ? (
                <>
                  <span>{partner.name}</span>
                  {partnerTerms && <a href={partnerTerms} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">Terms</a>}
                  {partnerPrivacy && <a href={partnerPrivacy} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">Privacy Policy</a>}
                </>
              ) : portal === null ? null : (
                <>
                  <span>{LEGAL_OPERATOR}</span>
                  <a href="/privacy-policy" className="font-semibold underline underline-offset-4">Privacy Policy</a>
                </>
              )}
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
