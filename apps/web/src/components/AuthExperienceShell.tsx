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

const outcomes = [
  { icon: MessageCircle, label: "Shared WhatsApp inbox" },
  { icon: Bot, label: "Automated follow-ups" },
  { icon: Users, label: "Conversation assignments" },
  { icon: ShieldCheck, label: "Meta onboarding" },
];

const FALLBACK: PublicPortalContent = {
  title: "Give your team one WhatsApp workspace",
  excerpt:
    "Pick up where your team left off, follow up with customers, and manage campaigns in the same workspace.",
  body: "Role-based workspace access and audit logs",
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

  return (
    <div className="min-h-full bg-[#f7f9f3]">
      <div className="mx-auto grid min-h-svh max-w-[1680px] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <aside className="relative isolate hidden flex-col overflow-hidden bg-[#17271b] bg-[radial-gradient(ellipse_at_top_right,#3a522a,transparent_65%)] px-10 py-9 text-white lg:flex xl:px-16">
          <Link href={homeHref} className="relative inline-flex self-start rounded-xl" aria-label={`${PUBLIC_BRAND} home`}>
            <PublicBrandLockup dark />
          </Link>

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
            <Link href={homeHref} className="mb-6 inline-flex rounded-xl lg:hidden" aria-label={`${PUBLIC_BRAND} home`}>
              <PublicBrandLockup />
            </Link>
            <div className="nx-auth-card rounded-[1.5rem] border border-[#e0e7d9] bg-white p-5 shadow-[0_18px_50px_rgba(43,64,34,.08)] sm:p-8">
              {children}
            </div>
            <footer className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs leading-5 text-[#55664f]">
              <span>{LEGAL_OPERATOR}</span>
              <a href="/privacy-policy" className="font-semibold underline underline-offset-4">Privacy Policy</a>
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
