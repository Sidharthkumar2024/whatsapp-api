"use client";

import Image from "next/image";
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
  Target,
  type LucideIcon,
} from "lucide-react";
import { safeHttpUrl, usePartnerPortal, type PartnerPortalStatus } from "../hooks/usePartnerPortal";
import { api } from "../lib/api";
import { COMPANY_BRAND, PRODUCT_NAME } from "../lib/brand";
import { platformAppHref } from "../lib/platformOrigins";
import { SignInNotice } from "./SignInNotice";
import { HeaderNotifications, UserMenu } from "./HeaderAccountActions";
import { PortalAppearance, usePortalAppearance } from "./PortalAppearance";

const NAV: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: "/agent/home", label: "My Queue", icon: LayoutDashboard },
  { href: "/agent/inbox", label: "Inbox", icon: Inbox },
  { href: "/agent/tasks", label: "Tasks", icon: ClipboardCheck },
  { href: "/agent/leads", label: "My leads", icon: Target },
  { href: "/agent/appointments", label: "Schedule", icon: CalendarDays },
];

function AgentBrand({ portal, dark }: { portal: PartnerPortalStatus | null; dark: boolean }) {
  if (portal === null) return <span className="block h-9 w-36 max-w-full" aria-hidden="true" />;

  const partner = portal.found ? portal.brand : null;
  const logo = (dark ? safeHttpUrl(partner?.logoDarkUrl) : null) ?? safeHttpUrl(partner?.logoUrl);
  return (
    <div className="flex min-w-0 items-center gap-3">
      {logo ? (
        <img src={logo} alt="" width={36} height={36} referrerPolicy="no-referrer" className="size-9 flex-none object-contain" />
      ) : partner ? null : (
        <Image src="/brand/nexadly-mark.png" alt="" width={36} height={36} className="flex-none" />
      )}
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[15px] font-extrabold tracking-[-0.03em] text-[var(--nx-text)]">{partner?.name ?? PRODUCT_NAME}</span>
        {partner ? null : <span className="nx-mono truncate text-[8px] font-semibold text-[var(--nx-muted)]">by {COMPANY_BRAND}</span>}
      </span>
    </div>
  );
}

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
  const inboxLayout = pathname === "/agent/inbox";
  const appearance = usePortalAppearance();
  const portal = usePartnerPortal();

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
    <div className={`flex bg-[var(--nx-canvas)] ${inboxLayout ? "h-dvh overflow-hidden" : "min-h-full"}${appearance.dark ? " dark" : ""}`} data-portal-appearance={appearance.dark ? "dark" : "light"}>
      <SignInNotice />
      <aside className="hidden w-64 shrink-0 border-r border-[var(--nx-border)] bg-[var(--nx-surface)] md:flex md:flex-col">
        <div className="flex h-16 items-center border-b border-[var(--nx-border)] px-4">
          <AgentBrand portal={portal} dark={appearance.dark} />
        </div>
        <nav className={`flex-1 space-y-0.5 p-3${inboxLayout ? " min-h-0 overflow-y-auto" : ""}`}>
          <p className="nx-mono px-3 pb-2 pt-1 text-[8.5px] font-semibold text-[var(--nx-muted)]">
            My work
          </p>
          {NAV.map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={platformAppHref(item.href)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                  active
                    ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)] shadow-[inset_3px_0_0_var(--ag-green-strong)]"
                    : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-[var(--nx-border)] p-3">
          <div role="region" aria-label="Agent account" className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3.5 text-[var(--nx-text)]">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#5c52d6] text-xs font-bold text-white">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--nx-text)]">
                  {user.name}
                </div>
                <div className="truncate text-[11px] text-[var(--nx-muted)]">{user.email}</div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-2.5 py-2 text-[11px] font-semibold text-[var(--ag-green-strong)]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Live presence active
            </div>
            <button
              type="button"
              onClick={signOut}
              className="nx-button nx-button-secondary mt-2 min-h-11 w-full justify-start text-left text-xs"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <div className={`min-w-0 flex-1${inboxLayout ? " flex min-h-0 flex-col" : ""}`}>
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 backdrop-blur md:h-16 md:px-6">
          <div className="min-w-0 md:hidden"><AgentBrand portal={portal} dark={appearance.dark} /></div>
          <div className="hidden md:block">
            <p className="nx-mono text-[8.5px] font-semibold text-[var(--nx-muted)]">
              Agent portal
            </p>
            <p className="mt-0.5 text-sm font-bold text-[var(--nx-text)]">Your live work queue</p>
          </div>
          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            <span className="hidden items-center gap-2 rounded-full border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--ag-green-strong)] md:inline-flex">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Available
            </span>
            <PortalAppearance />
            <HeaderNotifications key={`${user.tenantId}:${user.id}`} user={user} />
            <UserMenu user={user} signOut={signOut} workspace />
          </div>
        </header>
        <main className={inboxLayout ? "flex min-h-0 flex-1 flex-col" : "overflow-auto bg-[var(--nx-canvas)] p-4 pb-24 md:p-6 md:pb-6"}>
          {children}
        </main>
        <nav
          aria-label="Agent navigation"
          className={`z-30 grid grid-cols-5 border-t border-[var(--nx-border)] bg-[var(--nx-surface)] px-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1 shadow-[0_-8px_24px_rgba(18,18,26,0.06)] md:hidden ${inboxLayout ? "relative shrink-0" : "fixed inset-x-0 bottom-0"}`}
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
                  active ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
