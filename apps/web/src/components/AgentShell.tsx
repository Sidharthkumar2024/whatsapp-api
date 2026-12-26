"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import {
  Activity,
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Inbox,
  KanbanSquare,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Target,
  type LucideIcon,
} from "lucide-react";
import { NexadlyLogo } from "./NexadlyLogo";
import { api, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";
import { PRODUCT_NAME } from "../lib/brand";
import { platformAppHref } from "../lib/platformOrigins";
import { SignInNotice } from "./SignInNotice";
import { HeaderNotifications, UserMenu } from "./HeaderAccountActions";
import { GlobalAnnouncement } from "./GlobalAnnouncement";
import { WorkspaceAssistant } from "./WorkspaceAssistant";
import { PortalAppearance, usePortalAppearance, useRememberPortalTheme } from "./PortalAppearance";
import "../styles/console.css";
import { safeHttpUrl, usePartnerPortal, type PartnerPortalBrand } from "../hooks/usePartnerPortal";

const NAV: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: "/agent/home", label: "My Queue", icon: LayoutDashboard },
  { href: "/agent/inbox", label: "Inbox", icon: Inbox },
  { href: "/agent/tasks", label: "Tasks", icon: ClipboardCheck },
  { href: "/agent/leads", label: "My leads", icon: Target },
  { href: "/agent/appointments", label: "Schedule", icon: CalendarDays },
];

/** CRM pages an agent can open. On a phone they are tabs above the page. */
const CRM_NAV: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: "/crm", label: "CRM home", icon: LayoutGrid },
  { href: "/pipelines", label: "Deals", icon: KanbanSquare },
  { href: "/companies", label: "Companies", icon: Building2 },
  { href: "/quotations", label: "Quotations", icon: FileText },
];

interface AgentPresence {
  config: { availability: "AVAILABLE" | "BUSY" | "OFFLINE"; livePresenceEnabled: boolean };
  liveOnline: boolean;
}

const AVAILABILITY_LABELS = { AVAILABLE: "Available", BUSY: "Busy", OFFLINE: "Offline" } as const;

function AgentBrand({ brand }: { brand: PartnerPortalBrand | null }) {
  const logo = safeHttpUrl(brand?.logoUrl);
  return (
    <div className="flex min-w-0 items-center gap-3">
      {logo ? (
        <img src={logo} alt="" className="h-9 max-w-24 shrink-0 object-contain" />
      ) : brand ? (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ag-green-strong)] text-sm font-bold text-white">{brand.name.slice(0, 1).toUpperCase()}</span>
      ) : null}
      <span className="flex min-w-0 flex-col leading-tight">
        {brand ? <span className="truncate text-[15px] font-extrabold tracking-[-0.03em] text-[var(--nx-text)]">{brand.name}</span> : <NexadlyLogo height={24} />}
        <span className="nx-mono truncate text-[8px] font-semibold text-[var(--nx-muted)]">Agent portal</span>
      </span>
    </div>
  );
}

export function AgentShell({
  user,
  signOut,
  children,
  features,
}: {
  user: AuthUserPublic;
  signOut: () => void;
  children: ReactNode;
  /** Missing means the page did not load them; the server still decides. */
  features?: Record<string, boolean> | null;
}) {
  const pathname = usePathname() ?? "/";
  const crmNav = features?.crm === false ? [] : CRM_NAV;
  const crmActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`) || (href === "/pipelines" && pathname.startsWith("/deals/"));
  const inboxLayout = pathname === "/agent/inbox";
  const appearance = usePortalAppearance();
  useRememberPortalTheme(appearance.dark ? "dark" : "light");
  const portal = usePartnerPortal();
  const brand = portal?.found ? portal.brand : null;
  const identity = `${user.tenantId}:${user.id}`;
  const [presence, setPresence] = useState<{ identity: string; data: AgentPresence } | null>(null);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [retryPresence, setRetryPresence] = useState(0);
  const currentPresence = presence?.identity === identity ? presence.data : null;
  const presenceUnavailable = presenceError === identity;
  const availability = presenceUnavailable ? "Availability unavailable"
    : currentPresence ? AVAILABILITY_LABELS[currentPresence.config.availability] : "Checking availability";
  const presenceLabel = presenceUnavailable ? "Presence could not be refreshed"
    : !currentPresence ? "Checking presence"
      : !currentPresence.config.livePresenceEnabled ? "Live presence is off"
        : currentPresence.liveOnline ? "Live presence active" : "Live presence inactive";

  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    let pending = false;
    const heartbeat = async () => {
      if (document.visibilityState !== "visible" || pending) return;
      pending = true;
      try {
        const data = await api.post<AgentPresence>("/api/v1/workforce/me/heartbeat", {}, { signal: controller.signal });
        if (!data?.config || !(data.config.availability in AVAILABILITY_LABELS)) throw new Error("Availability could not be read.");
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
          setPresence({ identity, data });
          setPresenceError(null);
        }
      } catch {
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) setPresenceError(identity);
      } finally {
        pending = false;
      }
    };
    void heartbeat();
    const interval = window.setInterval(() => void heartbeat(), 60_000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [identity, retryPresence]);

  return (
    <div className={`nx-console nx-agent-shell flex bg-[var(--nx-canvas)] ${inboxLayout ? "h-dvh overflow-hidden" : "min-h-full"}${appearance.dark ? " dark" : ""}`} data-portal-appearance={appearance.dark ? "dark" : "light"} data-portal-role={user.role}>
      <a className="nx-portal-skip-link" href="#portal-main">Skip to content</a>
      <SignInNotice />
      <aside data-portal-sidebar className="hidden w-64 shrink-0 border-r border-[var(--nx-border)] bg-[var(--nx-surface)] md:flex md:flex-col">
        <div className="flex h-16 items-center border-b border-[var(--nx-border)] px-4">
          <AgentBrand brand={brand} />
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
          {crmNav.length > 0 && <p className="nx-mono px-3 pb-2 pt-4 text-[8.5px] font-semibold text-[var(--nx-muted)]">CRM</p>}
          {crmNav.map((item) => {
            const active = crmActive(item.href);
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
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0b8560] text-xs font-bold text-white">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--nx-text)]">
                  {user.name}
                </div>
                <div className="truncate text-[11px] text-[var(--nx-muted)]">{user.email}</div>
              </div>
            </div>
            <div role="status" className={`mt-3 flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${presenceUnavailable ? "nx-status-warning" : "nx-status-success"}`}>
              {presenceUnavailable ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              {presenceLabel}
            </div>
            <button
              type="button"
              onClick={signOut}
              className="nx-button nx-button-danger mt-2 min-h-11 w-full justify-start text-left text-xs"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <div className={`min-w-0 flex-1${inboxLayout ? " flex min-h-0 flex-col" : ""}`}>
        <header data-portal-header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 backdrop-blur md:h-16 md:px-6">
          <div className="min-w-0 md:hidden"><AgentBrand brand={brand} /></div>
          <div className="hidden md:block">
            <p className="nx-mono text-[8.5px] font-semibold text-[var(--nx-muted)]">
              Agent portal
            </p>
            <p className="nx-portal-page-title mt-0.5 text-sm font-bold text-[var(--nx-text)]">Your live work queue</p>
          </div>
          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            <span className="hidden items-center gap-2 rounded-full border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--ag-green-strong)] md:inline-flex">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              {availability}
            </span>
            {presenceUnavailable && <button type="button" onClick={() => setRetryPresence((value) => value + 1)} className="nx-button nx-button-secondary min-h-11 text-xs" aria-label="Retry availability">Retry availability</button>}
            <PortalAppearance />
            <HeaderNotifications key={`${user.tenantId}:${user.id}`} user={user} />
            <UserMenu user={user} signOut={signOut} workspace />
          </div>
        </header>
        <main id="portal-main" tabIndex={-1} className={`nx-portal-content ${inboxLayout ? "flex min-h-0 flex-1 flex-col" : "overflow-auto bg-[var(--nx-canvas)] p-4 pb-24 md:p-6 md:pb-6"}`}>
          {!inboxLayout && <GlobalAnnouncement siteNotice={false} />}
          {!inboxLayout && features?.aiAssistant !== false && <div className="mb-3 flex justify-end"><WorkspaceAssistant canDraft={false} /></div>}
          {crmNav.some((item) => crmActive(item.href)) && (
            <nav aria-label="CRM" className="mb-4 flex gap-2 overflow-x-auto pb-1 md:hidden">
              {crmNav.map((item) => <Link key={item.href} href={platformAppHref(item.href)} aria-current={crmActive(item.href) ? "page" : undefined}
                className={`inline-flex min-h-10 shrink-0 items-center rounded-full border border-[var(--nx-border)] px-4 text-sm ${crmActive(item.href) ? "bg-[var(--nx-control-selected)] font-semibold text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)]"}`}>{item.label}</Link>)}
            </nav>
          )}
          {pathname.startsWith("/agent/leads") && crmNav.length > 0 && <Link href={platformAppHref("/crm")} className="nx-workspace-button mb-4 min-h-10 md:hidden">Open CRM</Link>}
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
