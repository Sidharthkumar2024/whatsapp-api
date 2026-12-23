import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function AuthEntryHeader({ title, description, actionLabel, actionHref }: {
  title: string;
  description: string;
  actionLabel: string;
  actionHref: string;
}) {
  return (
    <header className="border-b border-[#e0e7d9] pb-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1>{title}</h1>
        <Link
          href={actionHref}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#c9d8be] bg-[#eef4e8] px-3 text-sm hover:border-[#809c6f] hover:bg-[#e2eed8]"
        >
          {actionLabel}
          <ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
        </Link>
      </div>
      <p className="mt-2 text-sm leading-6 text-[#526053]">{description}</p>
    </header>
  );
}
