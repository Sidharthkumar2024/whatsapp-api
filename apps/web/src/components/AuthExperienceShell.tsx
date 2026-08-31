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
import {
  authExperienceSlug,
  portalContentOrFallback,
  type PublicPortalContent,
} from "../lib/portalExperience";

const outcomes = [
  { icon: MessageCircle, label: "Shared WhatsApp inbox" },
  { icon: Bot, label: "Governed AI automation" },
  { icon: Users, label: "Team routing and ownership" },
  { icon: ShieldCheck, label: "Official Meta onboarding" },
];

const FALLBACK: PublicPortalContent = {
  title: "Convert conversations into repeatable growth.",
  excerpt:
    "Sales, support, campaigns, AI agents, and partner operations—connected to the WhatsApp channel your customers already use.",
  body: "Multi-tenant security, audit logs, and RBAC included.",
  publishedAt: null,
};

export function AuthExperienceShell({ children }: { children: ReactNode }) {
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
    <div className="relative min-h-full overflow-hidden bg-[#f7f7fa]">
      <div className="nx-grid-bg pointer-events-none absolute inset-0" />
      <div className="relative mx-auto grid min-h-screen max-w-[1440px] lg:grid-cols-[0.95fr_1.05fr]">
        <aside className="relative hidden overflow-hidden bg-[#12121a] px-12 py-10 text-white lg:flex lg:flex-col">
          <div className="absolute -right-28 -top-24 h-80 w-80 rounded-full bg-[#5c52d6]/30 blur-3xl" />
          <div className="absolute -bottom-40 -left-28 h-96 w-96 rounded-full bg-[#159669]/15 blur-3xl" />
          <Link href="/" className="relative flex items-center gap-3">
            <span className="nx-brand-orb flex h-10 w-10 items-center justify-center rounded-xl">
              <MessageCircle className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-base font-extrabold tracking-[-0.03em]">
                NexaFlow
              </span>
              <span className="nx-mono mt-1 block text-[8px] font-semibold text-[#9c98db]">
                WhatsApp customer OS
              </span>
            </span>
          </Link>

          <div className="relative my-auto max-w-xl py-16">
            <span className="nx-mono text-[10px] font-semibold text-[#a7a1ff]">
              One workspace. Every conversation.
            </span>
            <h1 className="nx-display mt-5 text-5xl leading-[1.04] text-white xl:text-6xl">
              {content.title}
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-[#aaaab6]">
              {content.excerpt}
            </p>
            <div className="mt-10 grid gap-3 sm:grid-cols-2">
              {outcomes.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3"
                >
                  <item.icon className="h-4 w-4 text-[#8f86ff]" />
                  <span className="text-sm font-medium text-[#e3e3eb]">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="relative flex items-center gap-2 text-xs text-[#8d8d99]">
            <CheckCircle2 className="h-4 w-4 text-[#32c48d]" />
            {content.body}
          </div>
        </aside>

        <main className="flex min-h-screen items-center justify-center p-5 sm:p-8 lg:p-12">
          <div className="w-full max-w-[480px]">
            <Link href="/" className="mb-8 flex items-center gap-3 lg:hidden">
              <span className="nx-brand-orb flex h-10 w-10 items-center justify-center rounded-xl text-white">
                <MessageCircle className="h-5 w-5" />
              </span>
              <span className="text-base font-extrabold tracking-[-0.03em]">
                NexaFlow
              </span>
            </Link>
            <div className="nx-auth-card nx-card-elevated p-6 sm:p-9">
              {children}
            </div>
            <p className="mt-6 text-center text-xs leading-5 text-[#8b8b97]">
              By continuing, you agree to NexaFlow&apos;s secure workspace policies.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
