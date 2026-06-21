"use client";

// Sub-navigation across the Help Center area (Articles | Categories).

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/help-center", label: "Articles" },
  { href: "/help-center/categories", label: "Categories" },
];

export function HelpCenterTabs() {
  const pathname = usePathname();
  return (
    <div className="mb-6 flex items-center gap-1 border-b border-slate-200 text-sm">
      {TABS.map((t) => {
        const active = pathname === t.href;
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
