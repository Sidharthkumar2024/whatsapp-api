"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Bot,
  CheckCircle2,
  MessageCircle,
  ShieldCheck,
  Users,
} from "lucide-react";
import { api } from "../lib/api";
import { LEGAL_OPERATOR, PUBLIC_BRAND } from "../lib/brand";
import {
  authExperienceSlug,
  portalContentOrFallback,
  type PublicPortalContent,
} from "../lib/portalExperience";
import { PublicBrandLockup } from "./marketing/PublicBrandLockup";
import { safeHttpUrl, usePartnerPortal, type PartnerPortalBrand } from "../hooks/usePartnerPortal";

/** The partner's logo, or its name, on its own custom domain. */
function PartnerLockup({ brand, dark = false }: { brand: PartnerPortalBrand; dark?: boolean }) {
  const logo = safeHttpUrl(dark ? brand.logoDarkUrl ?? brand.logoUrl : brand.logoUrl);
  return logo
    ? <img src={logo} alt={brand.name} className="h-10 w-auto max-w-[220px] object-contain" />
    : <span className={`text-lg font-extrabold tracking-tight ${dark ? "text-white" : "text-[#17271b]"}`}>{brand.name}</span>;
}

const outcomes = [
  { icon: MessageCircle, label: "Shared WhatsApp inbox" },
  { icon: Bot, label: "Automated follow-ups" },
  { icon: Users, label: "Conversation assignments" },
  { icon: ShieldCheck, label: "Meta onboarding" },
];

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
    <div className="min-h-full bg-[#f7f9f3]">
      <div className="mx-auto grid min-h-svh max-w-[1680px] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <aside className="relative isolate hidden flex-col overflow-hidden bg-[#17271b] bg-[radial-gradient(ellipse_at_top_right,#3a522a,transparent_65%)] px-10 py-9 text-white lg:flex xl:px-16">
          {partner ? (
            <span className="relative inline-flex self-start">{lockup(true)}</span>
          ) : (
            <Link href={homeHref} className="relative inline-flex self-start rounded-xl" aria-label={`${brandLabel} home`}>
              {lockup(true)}
            </Link>
          )}

          <div className="relative my-auto max-w-xl py-14">
            <span className="inline-flex rounded-full border border-[#93b879]/45 bg-[#a9d38b]/10 px-3 py-1.5 text-xs font-bold text-[#d5ebbd]">
              WhatsApp for business teams
            </span>
            <h2 className="nx-display mt-5 text-pretty text-4xl leading-[1.08] text-white xl:text-5xl">
              {content.title}
            </h2>
            <p className="mt-5 max-w-lg text-base leading-7 text-[#cedec7]">
              {content.excerpt}
            </p>
            <ul className="mt-8 grid gap-3 xl:grid-cols-2">
              {outcomes.map((item) => (
                <li
                  key={item.label}
                  className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-4 py-3"
                >
                  <item.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-[#c7ea9f]" />
                  <span className="text-sm font-medium text-[#eef5e9]">
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative flex items-center gap-2 text-sm text-[#cedec7]">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#c7ea9f]" />
            {content.body}
          </div>
        </aside>

        <main className="flex justify-center px-4 py-7 sm:items-center sm:p-8 lg:p-12">
          <div className="w-full max-w-[480px]">
            {partner ? (
              <span className="mb-6 inline-flex lg:hidden">{lockup()}</span>
            ) : (
              <Link href={homeHref} className="mb-6 inline-flex rounded-xl lg:hidden" aria-label={`${brandLabel} home`}>
                {lockup()}
              </Link>
            )}
            <div className="nx-auth-card rounded-[1.5rem] border border-[#e0e7d9] bg-white p-5 shadow-[0_18px_50px_rgba(43,64,34,.08)] sm:p-8">
              {children}
            </div>
            <footer className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs leading-5 text-[#55664f]">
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
