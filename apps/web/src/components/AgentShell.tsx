"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import {
  Activity,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Inbox,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Target,
  type LucideIcon,
} from "lucide-react";
import { api } from "../lib/api";
import { platformAppHref } from "../lib/platformOrigins";
import { SignInNotice } from "./SignInNotice";

const NAV: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: "/agent/home", label: "My Queue", icon: LayoutDashboard },
  { href: "/agent/inbox", label: "Inbox", icon: Inbox },
  { href: "/agent/tasks", label: "Tasks", icon: ClipboardCheck },
  { href: "/agent/leads", label: "My leads", icon: Target },
  { href: "/agent/appointments", label: "Schedule", icon: CalendarDays },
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

  useEffect(() => {
    const heartbeat = () => {
      if (document.visibilityState !== "visible") return;
      void api
        .post("/api/v1/workforce/me/heartbeat", {})
        .catch(() => undefined);
    };
    heartbeat();
    const interval = window.setInterval(heartbeat, 60_000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [user.id]);

  return (
    <div className="flex min-h-full bg-[#f7f7fa]">
      <SignInNotice />
      <aside className="hidden w-64 shrink-0 border-r border-[#e3eaf2] bg-white md:flex md:flex-col">
        <div className="flex h-16 items-center gap-3 border-b border-[#e3eaf2] px-4 text-sm font-semibold">
          <span className="nx-brand-orb inline-flex h-9 w-9 items-center justify-center rounded-xl text-white">
            <MessageCircle className="h-[18px] w-[18px]" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="font-extrabold tracking-[-0.03em] text-[#182333]">NexaFlow</span>
            <span className="nx-mono text-[8px] font-semibold text-[#8090a2]">
              Agent workspace
            </span>
          </span>
        </div>
        <nav className="flex-1 space-y-0.5 p-3">
          <p className="nx-mono px-3 pb-2 pt-1 text-[8.5px] font-semibold text-[#718096]">
            My work
          </p>
          {NAV.map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={platformAppHref(item.href)}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                  active
                    ? "bg-[#eaf2ff] text-[#1769e0] shadow-[inset_3px_0_0_#1769e0]"
                    : "text-[#687789] hover:bg-[#f5f8fc] hover:text-[#182333]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-[#e3eaf2] p-3">
          <div className="rounded-2xl border border-[#e3eaf2] bg-[#f8fafc] p-3.5">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#5c52d6] text-xs font-bold text-white">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#182333]">
                  {user.name}
                </div>
                <div className="truncate text-[11px] text-[#7b8998]">{user.email}</div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#159669]/20 bg-[#159669]/10 px-2.5 py-2 text-[11px] font-semibold text-[#61d4a7]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Live presence active
            </div>
            <button
              type="button"
              onClick={signOut}
              className="mt-2 flex w-full items-center gap-2 rounded-lg border border-[#dfe7ef] bg-white px-2.5 py-2 text-left text-xs font-semibold text-[#687789] hover:border-[#c9d8e8] hover:text-[#1769e0]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 hidden h-16 items-center justify-between border-b border-[#e4e4eb] bg-white/90 px-6 backdrop-blur-xl md:flex">
          <div>
            <p className="nx-mono text-[8.5px] font-semibold text-[#8b8b97]">
              WhatsApp operations
            </p>
            <p className="mt-0.5 text-sm font-bold text-[#17171f]">Your live work queue</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#ccecdf] bg-[#e9f8f1] px-3 py-1.5 text-xs font-semibold text-[#0f7a57]">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Available
            </span>
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#5c52d6] text-xs font-bold text-white">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
          </div>
        </header>
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#e4e4eb] bg-white/95 px-4 backdrop-blur md:hidden">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-950">
            <span className="nx-brand-orb inline-flex h-8 w-8 items-center justify-center rounded-lg text-white">
              <MessageCircle className="h-4 w-4" />
            </span>
            Agent workspace
          </div>
          <button
            type="button"
            onClick={signOut}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-950"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <main className="overflow-auto bg-[#f7f7fa] p-4 pb-24 md:p-6 md:pb-6">
          {children}
        </main>
      </div>
      <nav
        aria-label="Agent navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#e4e4eb] bg-white px-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1 shadow-[0_-8px_24px_rgba(18,18,26,0.06)] md:hidden"
      >
        {NAV.map((item) => {
          const active = pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={platformAppHref(item.href)}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-1.5 text-[10px] font-medium ${
                active ? "bg-[#eeedff] text-[#5147c3]" : "text-[#777783]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
