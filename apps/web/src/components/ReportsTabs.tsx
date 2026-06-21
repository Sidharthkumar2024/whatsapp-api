"use client";

// Sub-navigation across the Reports suite. New report pages register here.

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/reports/overview", label: "Overview" },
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
    <div className="mb-6 flex items-center gap-1 overflow-x-auto border-b border-slate-200 text-sm">
      {TABS.map((t) => {
        const active = pathname === t.href || pathname?.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 font-medium ${
              active
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
