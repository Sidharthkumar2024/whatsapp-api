"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Mail, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api";
import { PUBLIC_BRAND } from "../../lib/brand";
import { MarketingPageShell } from "./MarketingShell";

interface PublicContent {
  title: string;
  excerpt: string | null;
  body: string | null;
  publishedAt: string | null;
}

export function PublicCmsPage({
  type,
  slug,
  fallbackTitle,
  fallbackExcerpt,
  fallbackBody,
  actions = [],
}: {
  type: "PAGE" | "LEGAL";
  slug: string;
  fallbackTitle: string;
  fallbackExcerpt: string;
  fallbackBody: string;
  actions?: ReadonlyArray<{ label: string; href: string }>;
}) {
  const [content, setContent] = useState<PublicContent | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<PublicContent>(`/api/v1/public/cms/${type}/${slug}`, { auth: false, signal: controller.signal })
      .then((row) => {
        if (!controller.signal.aborted) setContent(row);
      })
      .catch(() => {
        // A safe built-in page remains available until SuperAdmin publishes
        // the customized CMS record.
      });
    return () => {
      controller.abort();
    };
  }, [slug, type]);

  const title = content?.title || fallbackTitle;
  const excerpt = content?.excerpt || fallbackExcerpt;
  const body = content?.body || fallbackBody;
  const Icon = type === "LEGAL" ? ShieldCheck : Mail;

  return (
    <MarketingPageShell>
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(circle_at_top_left,#eeedff,transparent_38%),#fbfbfd] px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#5c52d6] text-white shadow-[0_12px_30px_rgba(92,82,214,.22)]">
            <Icon className="h-5 w-5" />
          </span>
          <p className="nx-mono mt-7 text-[9px] font-semibold text-[#5c52d6]">{PUBLIC_BRAND}</p>
          <h1 className="nx-display mt-3 max-w-3xl text-4xl text-[#17171f] sm:text-5xl">{title}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-[#6c6c78]">{excerpt}</p>
        </div>
      </section>
      <section className="px-4 py-12 sm:px-6 lg:px-8">
        <article className="mx-auto max-w-4xl rounded-3xl border border-[#e4e4eb] bg-white p-6 shadow-[0_20px_60px_rgba(28,28,38,.06)] sm:p-10">
          <div className="whitespace-pre-wrap text-[15px] leading-8 text-[#454550]">{body}</div>
          {actions.length > 0 && (
            <nav aria-label="Contact options" className="mt-8 flex flex-wrap gap-3 border-t border-[#e4e4eb] pt-6">
              {actions.map(({ label, href }) => (
                <a key={href} href={href} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#d8ded6] bg-[#f7faf6] px-4 py-3 text-sm font-semibold text-[#285b38] hover:border-[#9fbaa6] hover:bg-[#edf5ee] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#166534]">
                  {label}<ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </a>
              ))}
            </nav>
          )}
          {content?.publishedAt && (
            <p className="mt-10 border-t border-[#eeeef3] pt-5 text-xs text-[#9696a3]">
              Published {new Date(content.publishedAt).toLocaleDateString()}
            </p>
          )}
        </article>
      </section>
    </MarketingPageShell>
  );
}
