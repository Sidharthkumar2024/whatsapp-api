"use client";

// Sub-navigation across the Reports suite. New report pages register here.

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/dashboard/analytics", label: "Analytics" },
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

export function ReportsTabs({ showAnalytics = true }: { showAnalytics?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Report sections" className="mb-5 flex flex-wrap gap-2 border-b border-[var(--nx-border)] pb-3">
      {TABS.filter(({ href }) => showAnalytics || href !== "/dashboard/analytics").map(({ href, label }) => {
        const active = pathname === href || (href !== "/dashboard/analytics" && pathname?.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-9 items-center rounded-[10px] border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] ${
              active
                ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
                : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-muted)] hover:border-[var(--nx-control-selected-border)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)] active:bg-[var(--nx-control-selected)] active:text-[var(--ag-green-strong)]"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
