"use client";

// Sub-navigation across the Reports suite. New report pages register here.

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/reports/overview", label: "Overview" },
  { href: "/reports/campaigns", label: "Campaigns" },
  { href: "/reports/conversations", label: "Conversations" },
  { href: "/reports/agents", label: "Agents" },
  { href: "/reports/team", label: "Team" },
  { href: "/reports/labels", label: "Labels" },
  { href: "/reports/inbox", label: "Inbox" },
  { href: "/reports/csat", label: "CSAT" },
  { href: "/reports/sla", label: "SLA" },
  { href: "/reports/bot", label: "Bot" },
];

export function ReportsTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Report sections" className="mb-5 flex min-w-0 items-center gap-1 overflow-x-auto border-b border-slate-200 text-sm">
      {TABS.map((t) => {
        const active = pathname === t.href || pathname?.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5c52d6] ${
              active
                ? "border-[#5147c3] text-[#5147c3]"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
