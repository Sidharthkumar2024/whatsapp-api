"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";

const NAV = [
  { href: "/agent/home", label: "My Queue" },
  { href: "/agent/inbox", label: "Inbox" },
  { href: "/agent/leads", label: "My leads" },
  { href: "/appointments", label: "Appointments" },
];

export function AgentShell({
  user,
  signOut,
  children,
  features: _features,
}: {
  user: AuthUserPublic;
  signOut: () => void;
  children: ReactNode;
  /** Ignored — keeps call sites compatible with DashboardShell. */
  features?: Record<string, boolean> | null;
}) {
  const pathname = usePathname() ?? "/";

  return (
    <div className="flex min-h-full">
      <aside className="hidden w-56 shrink-0 border-r border-slate-100 bg-white md:flex md:flex-col">
        <div className="flex h-16 items-center gap-3 border-b border-slate-100 px-4 text-sm font-semibold">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary-500 to-primary-700 text-base font-black text-white shadow-sm">
            N
          </span>
          <span className="flex flex-col leading-tight">
            <span className="font-black text-slate-950">Agent</span>
            <span className="text-[10px] font-medium text-slate-400">My workspace</span>
          </span>
        </div>
        <nav className="flex-1 space-y-0.5 p-3">
          {NAV.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`block rounded-xl px-3 py-2 text-sm font-medium ${
                  active
                    ? "bg-primary-50 text-primary-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <div className="truncate text-sm font-semibold text-slate-900">{user.name}</div>
            <button
              type="button"
              onClick={signOut}
              className="mt-2 block w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-left text-xs font-semibold text-slate-600 hover:text-slate-950"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main className="flex-1 overflow-auto bg-slate-50 p-4 md:p-6">{children}</main>
    </div>
  );
}
