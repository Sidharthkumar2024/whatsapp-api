"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import {
  BarChart3,
  Bot,
  Building2,
  ChevronDown,
  ClipboardList,
  Coins,
  CreditCard,
  FileText,
  Globe,
  LifeBuoy,
  Menu,
  MessageCircle,
  MessageSquare,
  Package,
  Palette,
  Settings,
  Smartphone,
  Sparkles,
  Tag,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import { api } from "../lib/api";
import { COMPANY_BRAND, PRODUCT_NAME } from "../lib/brand";
import { PortalAppearance, usePortalAppearance } from "./PortalAppearance";

interface MenuItemOverride {
  label?: string;
  icon?: string;
  enabled: boolean;
}

type MenuConfig = Partial<
  Record<
    | "Dashboard"
    | "Customers"
    | "Demos"
    | "Proposals"
    | "Wallet"
    | "PartnerPlan"
    | "CustomerPricing"
    | "PaymentGateways"
    | "Whitelabel"
    | "AndroidApp"
    | "Domains"
    | "Theme"
    | "Menu"
    | "Products"
    | "Tickets"
    | "Channels"
    | "AI"
    | "Team"
    | "Commissions"
    | "Invoices"
    | "Coupons"
    | "Audit"
    | "ApiKeys"
    | "Account"
    | "Support",
    MenuItemOverride
  >
>;

interface ServerMenuConfig {
  items: Array<{ key: string; label: string; icon: string; enabled: boolean }>;
}

type PartnerTierSummary = { code: string; name: string; whiteLabel: boolean; isActive: boolean };

const WHITE_LABEL_MENU_KEYS = new Set<keyof MenuConfig>([
  "Whitelabel", "AndroidApp", "Domains", "Theme", "Menu",
]);

const ADMIN_MENU_KEYS = new Set<keyof MenuConfig>([
  "Dashboard",
  "Customers",
  "Demos",
  "Proposals",
  "Products",
  "Tickets",
  "Channels",
  "AI",
  "Account",
]);
const STAFF_MENU_KEYS = new Set<keyof MenuConfig>(["Tickets", "Account"]);

function pathMatches(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function partnerPathAllowed(
  role: "OWNER" | "ADMIN" | "STAFF",
  pathname: string,
) {
  if (role === "OWNER") return true;
  const staffPaths = ["/partner/tickets", "/partner/account"];
  if (role === "STAFF") {
    return staffPaths.some((href) => pathMatches(pathname, href));
  }
  const adminPaths = [
    "/partner/dashboard",
    "/partner/customers",
    "/partner/demos",
    "/partner/proposals",
    "/partner/products",
    "/partner/review-requests",
    "/partner/tickets",
    "/partner/channels",
    "/partner/ai",
    "/partner/account",
  ];
  return adminPaths.some((href) => pathMatches(pathname, href));
}

function PartnerBrand({ logo, name }: { logo: string; name: string }) {
  const title = name || (logo ? "Partner Portal" : PRODUCT_NAME);
  const attribution = name ? "Partner portal" : logo ? null : `by ${COMPANY_BRAND}`;

  return (
    <div className="flex min-w-0 items-center gap-3">
      {logo ? (
        <img src={logo} alt="" className="h-8 max-w-[7rem] shrink-0 rounded object-contain" />
      ) : name ? (
        <span className="nx-brand-orb inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white">
          <MessageCircle aria-hidden="true" className="h-4 w-4" />
        </span>
      ) : (
        <Image src="/brand/nexadly-mark.png" alt="" width={36} height={36} className="flex-none" />
      )}
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[15px] font-extrabold tracking-[-0.03em]">{title}</span>
        {attribution && <span className="nx-mono truncate text-[8px] font-semibold opacity-75">{attribution}</span>}
      </span>
    </div>
  );
}

export function PartnerShell({
  user,
  signOut,
  children,
}: {
  user: AuthUserPublic;
  signOut: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();

  const appearance = usePortalAppearance();
  const theme = appearance.dark ? "dark" : "light";
  const [menuConfig, setMenuConfig] = useState<MenuConfig>({});
  const [brandLogo, setBrandLogo] = useState<string>("");
  const [brandName, setBrandName] = useState<string>("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileNavigation = useRef<HTMLElement>(null);
  const effectivePartnerRole = user.partnerRole ?? "OWNER";
  const workspaceKey = `${user.id}:${user.tenantId}`;
  const [tierProfile, setTierProfile] = useState<{ workspaceKey: string; tier: PartnerTierSummary | null } | null>(null);
  const currentProfile = effectivePartnerRole === "OWNER" && tierProfile?.workspaceKey === workspaceKey ? tierProfile : null;
  const tier = currentProfile?.tier ?? null;
  const whiteLabelUnavailable = Boolean(tier && (!tier.whiteLabel || tier.isActive === false));
  const retailUnavailable = whiteLabelUnavailable || Boolean(currentProfile && !tier);

  useEffect(() => {
    if (effectivePartnerRole !== "OWNER") return;
    const controller = new AbortController();
    void api.get<{ tier: PartnerTierSummary | null }>("/api/v1/partner/program", { signal: controller.signal })
      .then((program) => {
        if (!controller.signal.aborted) setTierProfile(program && "tier" in program ? { workspaceKey, tier: program.tier } : null);
      })
      .catch(() => { if (!controller.signal.aborted) setTierProfile(null); });
    return () => controller.abort();
  }, [effectivePartnerRole, workspaceKey]);

  const loadMenuConfig = useCallback(async () => {
    try {
      const data = await api.get<ServerMenuConfig | null>(
        "/api/v1/partner/menu-config",
      );
      if (data?.items) {
        const next: MenuConfig = {};
        for (const item of data.items) {
          (next as Record<string, MenuItemOverride>)[item.key] = {
            label: item.label,
            icon: item.icon,
            enabled: item.enabled,
          };
        }
        setMenuConfig(next);
      } else {
        setMenuConfig({});
      }
    } catch {
      // Non-fatal: shell renders default labels.
      setMenuConfig({});
    }
  }, []);

  useEffect(() => {
    void loadMenuConfig();

    const storedLogo = localStorage.getItem("nexaflow_brand_logo");
    if (storedLogo) setBrandLogo(storedLogo);

    const storedName = localStorage.getItem("nexaflow_brand_name");
    if (storedName) setBrandName(storedName);

    // /partner/menu dispatches this after a successful save.
    const handler = () => void loadMenuConfig();
    window.addEventListener("nexaflow-menu-change", handler);
    return () => window.removeEventListener("nexaflow-menu-change", handler);
  }, [loadMenuConfig]);

  const DEFAULT_NAV: Array<{
    key: keyof MenuConfig;
    href: string;
    label: string;
    icon: LucideIcon;
    group:
      | "Workspace"
      | "Sales & billing"
      | "Team & support"
      | "Advanced tools"
      | "White-label workspace";
  }> = [
    {
      key: "Dashboard",
      href: "/partner/dashboard",
      label: "Dashboard",
      icon: BarChart3,
      group: "Workspace",
    },
    {
      key: "Customers",
      href: "/partner/customers",
      label: "Customers",
      icon: Users,
      group: "Workspace",
    },
    {
      key: "Demos",
      href: "/partner/demos",
      label: "Demo workspaces",
      icon: Sparkles,
      group: "Workspace",
    },
    {
      key: "Commissions",
      href: "/partner/commissions",
      label: "Commissions",
      icon: Coins,
      group: "Sales & billing",
    },
    {
      key: "Invoices",
      href: "/partner/invoices",
      label: "Invoices",
      icon: CreditCard,
      group: "Sales & billing",
    },
    {
      key: "Coupons",
      href: "/partner/coupons",
      label: "Coupons",
      icon: Tag,
      group: "Advanced tools",
    },
    {
      key: "Proposals",
      href: "/partner/proposals",
      label: "Proposals",
      icon: FileText,
      group: "Advanced tools",
    },
    {
      key: "PartnerPlan",
      href: "/partner/plan",
      label: tier?.code === "REFERRAL" ? "Referral program" : tier?.code === "RESELLER" ? "Plan & sign-in address" : "Partner plan",
      icon: Coins,
      group: "Sales & billing",
    },
    {
      key: "Wallet",
      href: "/partner/wallet",
      label: "Partner wallet",
      icon: WalletCards,
      group: "Sales & billing",
    },
    { key: "CustomerPricing", href: "/partner/pricing", label: tier?.code === "RESELLER" && tier.isActive !== false ? "Reseller pricing" : retailUnavailable ? "Messaging rates" : "Customer pricing", icon: Tag, group: "Sales & billing" },
    { key: "PaymentGateways", href: "/partner/payment-gateways", label: "Payment gateways", icon: CreditCard, group: "Sales & billing" },
    {
      key: "Channels",
      href: "/partner/channels",
      label: "Customer connections",
      icon: MessageSquare,
      group: "Advanced tools",
    },
    {
      key: "AI",
      href: "/partner/ai",
      label: "Customer insights",
      icon: Bot,
      group: "Advanced tools",
    },
    {
      key: "Team",
      href: "/partner/team-members",
      label: "Teams",
      icon: Building2,
      group: "Team & support",
    },
    {
      key: "Tickets",
      href: "/partner/tickets",
      label: "Support Tickets",
      icon: LifeBuoy,
      group: "Team & support",
    },
    {
      key: "Account",
      href: "/partner/account",
      label: "Partner Profile",
      icon: Settings,
      group: "Team & support",
    },
    {
      key: "Support",
      href: "/partner/support",
      label: "Notifications & Support",
      icon: LifeBuoy,
      group: "Team & support",
    },
    {
      key: "Whitelabel",
      href: "/partner/whitelabel",
      label: "Brand & portal setup",
      icon: Tag,
      group: "White-label workspace",
    },
    {
      key: "AndroidApp",
      href: "/partner/android-app",
      label: "Branded Android app",
      icon: Smartphone,
      group: "White-label workspace",
    },
    {
      key: "Domains",
      href: "/partner/domains",
      label: "Domain health",
      icon: Globe,
      group: "White-label workspace",
    },
    {
      key: "Theme",
      href: "/partner/theme",
      label: "Portal theme",
      icon: Palette,
      group: "White-label workspace",
    },
    {
      key: "Menu",
      href: "/partner/menu",
      label: "Portal navigation",
      icon: Settings,
      group: "White-label workspace",
    },
    {
      key: "Products",
      href: "/partner/products",
      label: "Product Access",
      icon: Package,
      group: "Advanced tools",
    },
    {
      key: "Audit",
      href: "/partner/audit",
      label: "Audit Log",
      icon: ClipboardList,
      group: "Advanced tools",
    },
  ];

  useEffect(() => {
    if (!partnerPathAllowed(effectivePartnerRole, pathname)) {
      router.replace(
        effectivePartnerRole === "STAFF"
          ? "/partner/tickets"
          : "/partner/dashboard",
      );
    }
  }, [effectivePartnerRole, pathname, router]);

  const navItems = DEFAULT_NAV.filter((item) => {
    if (effectivePartnerRole === "ADMIN" && !ADMIN_MENU_KEYS.has(item.key)) {
      return false;
    }
    if (effectivePartnerRole === "STAFF" && !STAFF_MENU_KEYS.has(item.key)) {
      return false;
    }
    if (item.key === "AndroidApp" && (!tier?.whiteLabel || !tier.isActive)) return false;
    if (whiteLabelUnavailable && WHITE_LABEL_MENU_KEYS.has(item.key)) return false;
    if (retailUnavailable && item.key === "PaymentGateways") return false;
    const override = menuConfig[item.key];
    return override?.enabled !== false; // undefined => keep default-enabled
  }).map((item) => {
    const override = menuConfig[item.key];
    return {
      href: item.href,
      label: override?.label || item.label,
      Icon: item.icon,
      customIcon: override?.icon,
      group: item.group,
    };
  });

  const groupedNavigation = new Map<string, typeof navItems>();
  for (const item of navItems) {
    const existing = groupedNavigation.get(item.group) ?? [];
    existing.push(item);
    groupedNavigation.set(item.group, existing);
  }
  const groupOrder = ["Workspace", "Sales & billing", "White-label workspace", "Team & support", "Advanced tools"];
  const navGroups = groupOrder.flatMap((group) => {
    const items = groupedNavigation.get(group);
    return items?.length ? [{ group, items }] : [];
  });
  const currentDestination = navItems.find(({ href }) => pathMatches(pathname, href))?.label ?? "Partner portal";

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () => Array.from(mobileNavigation.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), summary',
    ) ?? []).filter((element) => element.getClientRects().length > 0);
    focusable()[0]?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("keydown", dismiss);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("keydown", dismiss);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [mobileOpen]);

  const style = {
    wrapper: "bg-[var(--nx-canvas)] text-[var(--nx-text)]",
    sidebar: "bg-[var(--nx-surface)] border-[var(--nx-border)] text-[var(--nx-muted)]",
    sidebarHeader: "border-[var(--nx-border)]",
    navActive: "bg-[var(--nx-control-selected)] font-semibold text-[var(--ag-green-strong)]",
    navHover: "hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)]",
    main: "bg-[var(--nx-canvas)] text-[var(--nx-text)]",
    footer: "border-[var(--nx-border)] text-[var(--nx-muted)] bg-[var(--nx-surface)]",
    header: "bg-[var(--nx-surface)] border-[var(--nx-border)]",
  };

  const tierDescription = tier?.code === "REFERRAL" ? "Referral links and sign-ups"
    : tier?.code === "RESELLER" ? "Customer workspaces and your sign-in address"
      : tier?.whiteLabel && tier.isActive ? "Branded customer portal and retail plans" : null;
  const priorityGroup = tier?.whiteLabel && tier.isActive ? "White-label workspace" : tierDescription ? "Sales & billing" : null;
  const navigation = (
    <>
      {tier && (
        <div className="mb-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3.5 py-3">
          <p className="truncate text-sm font-semibold text-[var(--nx-text)]" title={tier.name}>{tier.name}</p>
          {tierDescription && <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">{tierDescription}</p>}
        </div>
      )}
      <nav aria-label="Partner pages" className="space-y-2">
        {navGroups.map(({ group, items }, groupIndex) => {
          const groupActive = items.some(({ href }) => pathMatches(pathname, href));
          const open = groupActive || groupIndex === 0 || (pathname === "/partner/dashboard" && priorityGroup === group);
          return (
            <details key={`${group}-${groupActive}`} open={open} className="group">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-xs font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline-2 focus-visible:outline-[var(--nx-brand)]">
                {group}
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--nx-muted)] transition group-open:rotate-180" />
              </summary>
              <div className="mt-1 space-y-1">
                {items.map(({ href, label, Icon, customIcon }) => {
                  const active = pathMatches(pathname, href);
                  return (
                    <Link key={href} href={href} aria-current={active ? "page" : undefined}
                      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-[var(--nx-brand)] ${active ? style.navActive : `text-[var(--nx-muted)] ${style.navHover}`}`}>
                      {customIcon ? <span aria-hidden="true" className="w-4 shrink-0 text-center text-sm">{customIcon}</span>
                        : <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />}
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </div>
            </details>
          );
        })}
      </nav>
    </>
  );

  return (
    <div
      data-portal-appearance={theme === "light" ? "light" : "dark"}
      className={`nx-partner-shell flex h-dvh flex-col overflow-hidden font-sans ${style.wrapper}`}
    >
      {/* Top Header Navigation */}
      <header
        className={`sticky top-0 z-40 flex h-16 shrink-0 items-center justify-between border-b px-4 sm:px-6 ${style.header}`}
      >
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="nx-header-action nx-workspace-button h-9 w-9 md:hidden"
            aria-label="Open partner navigation"
            aria-expanded={mobileOpen}
          >
            <Menu className="h-4 w-4" />
          </button>
          <PartnerBrand logo={brandLogo} name={brandName} />
          <span className="hidden truncate border-s border-[var(--nx-border)] ps-4 text-sm font-medium text-[var(--nx-muted)] md:block">{currentDestination}</span>
        </div>

        <div className="flex items-center gap-3">
          <PortalAppearance />

          {/* User Profile Summary */}
          <div className="flex items-center gap-2">
            <div className="hidden text-right text-xs sm:block">
              <div className="font-semibold">{user.name}</div>
              <div className="text-xs text-[var(--nx-muted)]">
                Partner {effectivePartnerRole.toLowerCase()}
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-xs font-bold text-[var(--ag-green-strong)] uppercase">
              {user.name.substring(0, 2)}
            </div>
          </div>
        </div>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
            aria-label="Close partner navigation"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            ref={mobileNavigation}
            role="dialog"
            aria-modal="true"
            aria-label="Partner navigation"
            className={`relative flex h-full w-[min(86vw,320px)] flex-col justify-between border-r shadow-2xl transition-colors duration-300 ${style.sidebar}`}
          >
            <div
              className={`flex h-16 items-center justify-between border-b px-4 ${style.sidebarHeader}`}
            >
              <PartnerBrand logo={brandLogo} name={brandName} />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="nx-workspace-button h-10 w-10 p-0"
                aria-label="Close partner navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4">
              {navigation}
            </div>

            <div
              className={`border-t p-4 transition-colors duration-300 ${style.footer}`}
            >
              <div className="truncate text-sm font-medium text-inherit">
                {user.email}
              </div>
              <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ag-green-strong)]">
                {effectivePartnerRole} · Partner access
              </div>
              <button
                type="button"
                onClick={signOut}
                className="nx-workspace-button mt-3 min-h-11 w-full hover:border-red-300 hover:text-red-700"
              >
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Sidebar + Main Body wrapper */}
      <div className="flex min-h-0 min-w-0 flex-1">
        {/* Sidebar Nav */}
        <aside
          className={`hidden w-64 shrink-0 flex-col justify-between border-r transition-colors duration-300 md:flex ${style.sidebar}`}
        >
          <div className="flex-1 overflow-y-auto py-4 px-3">
            {navigation}
          </div>

          {/* Sidebar Footer Details */}
          <div
            className={`p-4 border-t transition-colors duration-300 ${style.footer}`}
          >
            <div className="truncate text-sm font-medium text-inherit">
              {user.email}
            </div>
            <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ag-green-strong)]">
              {effectivePartnerRole} · Partner access
            </div>
            <button
              type="button"
              onClick={signOut}
              className="nx-workspace-button mt-3 min-h-11 w-full hover:border-red-300 hover:text-red-700"
            >
              Sign out
            </button>
          </div>
        </aside>

        {/* Content Portal */}
        <main
          aria-label="Partner workspace"
          className={`min-h-0 min-w-0 flex-1 overflow-y-auto p-4 pb-8 sm:p-6 lg:p-8 ${style.main}`}
        >
          <div className="w-full min-w-0">{children}</div>
        </main>
      </div>
    </div>
  );
}
