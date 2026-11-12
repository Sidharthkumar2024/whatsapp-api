"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useCallback, useEffect, useState } from "react";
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
  Sparkles,
  Tag,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import { api } from "../lib/api";
import { COMPANY_BRAND, PRODUCT_NAME } from "../lib/brand";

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
    | "Whitelabel"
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

  // The reference portal uses a bright, low-noise control plane. White-label
  // customers can still preview the other supported themes.
  const [theme, setTheme] = useState<"dark" | "light" | "glass" | "sunset">(
    "light",
  );
  const [menuConfig, setMenuConfig] = useState<MenuConfig>({});
  const [brandLogo, setBrandLogo] = useState<string>("");
  const [brandName, setBrandName] = useState<string>("");
  const [mobileOpen, setMobileOpen] = useState(false);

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
    const storedTheme = localStorage.getItem("nexaflow_partner_theme_v2") as
      "dark" | "light" | "glass" | "sunset" | null;
    if (storedTheme) setTheme(storedTheme);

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

  const toggleTheme = () => {
    const themes: ("dark" | "light" | "glass" | "sunset")[] = [
      "dark",
      "light",
      "glass",
      "sunset",
    ];
    const nextIdx = (themes.indexOf(theme) + 1) % themes.length;
    const nextTheme = themes[nextIdx];
    setTheme(nextTheme);
    localStorage.setItem("nexaflow_partner_theme_v2", nextTheme);
    // Dispatch a custom event to notify child components of the theme change
    window.dispatchEvent(new Event("nexaflow-theme-change"));
  };

  const DEFAULT_NAV: Array<{
    key: keyof MenuConfig;
    href: string;
    label: string;
    icon: LucideIcon;
    group:
      | "Overview"
      | "Commerce"
      | "WhatsApp"
      | "Management"
      | "White label"
      | "Developer";
  }> = [
    {
      key: "Dashboard",
      href: "/partner/dashboard",
      label: "Dashboard",
      icon: BarChart3,
      group: "Overview",
    },
    {
      key: "Customers",
      href: "/partner/customers",
      label: "Customers",
      icon: Users,
      group: "Overview",
    },
    {
      key: "Demos",
      href: "/partner/demos",
      label: "Demo-to-Paid",
      icon: Sparkles,
      group: "Overview",
    },
    {
      key: "Commissions",
      href: "/partner/commissions",
      label: "Commissions",
      icon: Coins,
      group: "Commerce",
    },
    {
      key: "Invoices",
      href: "/partner/invoices",
      label: "Invoices",
      icon: CreditCard,
      group: "Commerce",
    },
    {
      key: "Coupons",
      href: "/partner/coupons",
      label: "Coupons",
      icon: Tag,
      group: "Commerce",
    },
    {
      key: "Proposals",
      href: "/partner/proposals",
      label: "Proposals",
      icon: FileText,
      group: "Commerce",
    },
    {
      key: "PartnerPlan",
      href: "/partner/plan",
      label: "Partner plan",
      icon: Coins,
      group: "Commerce",
    },
    {
      key: "Wallet",
      href: "/partner/wallet",
      label: "Wallet & Recharge",
      icon: WalletCards,
      group: "Commerce",
    },
    {
      key: "Channels",
      href: "/partner/channels",
      label: "WhatsApp Accounts",
      icon: MessageSquare,
      group: "WhatsApp",
    },
    {
      key: "AI",
      href: "/partner/ai",
      label: "AI overview",
      icon: Bot,
      group: "WhatsApp",
    },
    {
      key: "Team",
      href: "/partner/team-members",
      label: "Teams",
      icon: Building2,
      group: "Management",
    },
    {
      key: "Tickets",
      href: "/partner/tickets",
      label: "Support Tickets",
      icon: LifeBuoy,
      group: "Management",
    },
    {
      key: "Account",
      href: "/partner/account",
      label: "Partner Profile",
      icon: Settings,
      group: "Management",
    },
    {
      key: "Support",
      href: "/partner/support",
      label: "Notifications & Support",
      icon: LifeBuoy,
      group: "Management",
    },
    {
      key: "Whitelabel",
      href: "/partner/whitelabel",
      label: "White-label Setup",
      icon: Tag,
      group: "White label",
    },
    {
      key: "Domains",
      href: "/partner/domains",
      label: "Domain Health",
      icon: Globe,
      group: "White label",
    },
    {
      key: "Theme",
      href: "/partner/theme",
      label: "Theme Builder",
      icon: Palette,
      group: "White label",
    },
    {
      key: "Menu",
      href: "/partner/menu",
      label: "UI/Menu Manager",
      icon: Settings,
      group: "White label",
    },
    {
      key: "Products",
      href: "/partner/products",
      label: "Product Access",
      icon: Package,
      group: "White label",
    },
    {
      key: "ApiKeys",
      href: "/partner/api-keys",
      label: "API Keys",
      icon: Settings,
      group: "Developer",
    },
    {
      key: "Audit",
      href: "/partner/audit",
      label: "Audit Log",
      icon: ClipboardList,
      group: "Developer",
    },
  ];

  const effectivePartnerRole = user.partnerRole ?? "OWNER";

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
  const navGroups = Array.from(groupedNavigation.entries());

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Helper classes depending on theme
  const getThemeClasses = () => {
    switch (theme) {
      case "dark":
        return {
          wrapper: "bg-[#12121a] text-[#e8e8ee] dark-theme",
          sidebar: "bg-[#15151e] border-[#2b2b36] text-[#aaaab6]",
          sidebarHeader: "border-[#2b2b36]",
          navActive:
            "bg-[#5c52d6] text-white shadow-[0_8px_20px_rgba(92,82,214,.24)]",
          navHover: "hover:bg-white/[0.065] hover:text-white",
          main: "bg-[#12121a] text-[#e8e8ee]",
          footer: "border-[#2b2b36] text-[#8d8d99] bg-white/[0.025]",
          header: "bg-[#15151e]/90 border-[#2b2b36] backdrop-blur-xl",
        };
      case "glass":
        return {
          wrapper:
            "bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 text-slate-100 glass-theme",
          sidebar: "bg-white/5 border-white/10 text-slate-300 backdrop-blur-xl",
          sidebarHeader: "border-white/10",
          navActive:
            "bg-indigo-500/20 border border-indigo-500/40 text-white shadow-xl shadow-indigo-500/10",
          navHover: "hover:bg-white/10 hover:text-white",
          main: "bg-transparent text-slate-100",
          footer: "border-white/10 text-slate-400 bg-white/5 backdrop-blur-md",
          header: "bg-white/5 border-white/10 backdrop-blur-xl",
        };
      case "sunset":
        return {
          wrapper:
            "bg-gradient-to-tr from-slate-950 via-purple-950 to-rose-950 text-rose-100 sunset-theme",
          sidebar:
            "bg-slate-900/80 border-rose-900/30 text-rose-200 backdrop-blur-md",
          sidebarHeader: "border-rose-900/30",
          navActive:
            "bg-gradient-to-r from-rose-600 to-amber-500 text-white shadow-lg shadow-rose-600/20",
          navHover: "hover:bg-rose-950/40 hover:text-white",
          main: "bg-transparent text-rose-100",
          footer: "border-rose-900/30 text-rose-300 bg-slate-900/60",
          header: "bg-slate-900/60 border-rose-900/30 backdrop-blur-md",
        };
      case "light":
      default:
        return {
          wrapper: "bg-slate-50 text-slate-900 light-theme",
          sidebar: "bg-white border-slate-200 text-slate-600",
          sidebarHeader: "border-slate-200",
          navActive:
            "bg-[#eaf2ff] font-semibold text-[#1769e0] shadow-[inset_3px_0_0_#1769e0]",
          navHover: "hover:bg-[#f5f8fc] hover:text-[#182333]",
          main: "bg-slate-50 text-slate-900",
          footer: "border-slate-200 text-slate-500 bg-white",
          header: "bg-white border-slate-200",
        };
    }
  };

  const style = getThemeClasses();

  return (
    <div
      className={`nx-partner-shell flex min-h-screen flex-col font-sans transition-all duration-500 ${style.wrapper}`}
    >
      {/* Top Header Navigation */}
      <header
        className={`sticky top-0 z-40 flex h-14 items-center justify-between border-b px-4 transition-all duration-300 sm:px-6 ${style.header}`}
      >
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700/50 bg-slate-800/40 text-slate-200 transition hover:bg-slate-800 md:hidden"
            aria-label="Open partner navigation"
          >
            <Menu className="h-4 w-4" />
          </button>
          <PartnerBrand logo={brandLogo} name={brandName} />
          <span className="hidden rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-400 sm:inline-flex sm:items-center sm:gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
            Agency Portal Live
          </span>
        </div>

        <div className="flex items-center gap-3">
          {/* Quick Stats Summary */}
          <div className="hidden items-center gap-4 text-xs md:flex">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Total Margin
              </div>
              <div className="font-semibold text-emerald-400">+15% Markup</div>
            </div>
            <div className="h-8 w-px bg-slate-800"></div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Wallet Balance
              </div>
              <div className="font-semibold text-indigo-400">4,520 Credits</div>
            </div>
          </div>

          <div className="h-8 w-px bg-slate-800 hidden md:block"></div>

          {/* Theme Quick Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/50 bg-slate-800/40 text-slate-300 transition-transform duration-300 hover:scale-105 hover:bg-slate-800"
            title="Preview partner theme"
            aria-label="Preview partner theme"
          >
            <Palette className="h-4 w-4" />
          </button>

          {/* User Profile Summary */}
          <div className="flex items-center gap-2">
            <div className="hidden text-right text-xs sm:block">
              <div className="font-semibold">{user.name}</div>
              <div className="text-[10px] text-slate-400">
                Partner {effectivePartnerRole.toLowerCase()}
              </div>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-tr from-indigo-500 to-purple-600 text-xs font-bold text-white uppercase">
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
            className={`relative flex h-full w-[min(86vw,320px)] flex-col justify-between border-r shadow-2xl transition-colors duration-300 ${style.sidebar}`}
          >
            <div
              className={`flex h-14 items-center justify-between border-b px-4 ${style.sidebarHeader}`}
            >
              <PartnerBrand logo={brandLogo} name={brandName} />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/50 bg-slate-800/40 text-slate-200"
                aria-label="Close partner navigation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4">
              <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Agency Controls
              </div>
              <nav className="space-y-2">
                {navGroups.map(([group, items], groupIndex) => {
                  const groupActive = items.some(
                    (item) =>
                      pathname === item.href ||
                      pathname.startsWith(`${item.href}/`),
                  );
                  return (
                    <details
                      key={`${group}-${groupActive}`}
                      open={groupActive || groupIndex === 0}
                      className="group"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:bg-slate-100/70">
                        {group}
                        <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
                      </summary>
                      <div className="mt-1 space-y-1">
                        {items.map((item) => {
                          const active =
                            pathname === item.href ||
                            pathname.startsWith(`${item.href}/`);
                          const Icon = item.Icon;
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all duration-200 ${
                                active
                                  ? style.navActive
                                  : `text-slate-500 ${style.navHover}`
                              }`}
                            >
                              {item.customIcon ? (
                                <span className="w-4 text-center text-sm">
                                  {item.customIcon}
                                </span>
                              ) : (
                                <Icon className="h-4 w-4 shrink-0" />
                              )}
                              <span>{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </details>
                  );
                })}
              </nav>
            </div>

            <div
              className={`border-t p-4 transition-colors duration-300 ${style.footer}`}
            >
              <div className="truncate text-sm font-medium text-inherit">
                {user.email}
              </div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#1769e0]">
                {effectivePartnerRole} · Partner access
              </div>
              <button
                type="button"
                onClick={signOut}
                className="mt-3 flex w-full items-center justify-center rounded-md border border-slate-200 bg-white py-1.5 text-center text-xs font-semibold text-slate-600 transition-all duration-300 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              >
                Sign Out Account
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Sidebar + Main Body wrapper */}
      <div className="flex min-w-0 flex-1">
        {/* Sidebar Nav */}
        <aside
          className={`hidden w-64 shrink-0 flex-col justify-between border-r transition-colors duration-300 md:flex ${style.sidebar}`}
        >
          <div className="flex-1 overflow-y-auto py-4 px-3">
            <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Agency Controls
            </div>
            <nav className="space-y-2">
              {navGroups.map(([group, items], groupIndex) => {
                const groupActive = items.some(
                  (item) =>
                    pathname === item.href ||
                    pathname.startsWith(`${item.href}/`),
                );
                return (
                  <details
                    key={`${group}-${groupActive}`}
                    open={groupActive || groupIndex === 0}
                    className="group"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:bg-slate-100/70">
                      {group}
                      <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
                    </summary>
                    <div className="mt-1 space-y-1">
                      {items.map((item) => {
                        const active =
                          pathname === item.href ||
                          pathname.startsWith(`${item.href}/`);
                        const Icon = item.Icon;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-200 ${
                              active
                                ? style.navActive
                                : `text-slate-500 ${style.navHover}`
                            }`}
                          >
                            {item.customIcon ? (
                              <span className="w-4 text-center text-sm">
                                {item.customIcon}
                              </span>
                            ) : (
                              <Icon className="h-4 w-4 shrink-0" />
                            )}
                            <span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </details>
                );
              })}
            </nav>
          </div>

          {/* Sidebar Footer Details */}
          <div
            className={`p-4 border-t transition-colors duration-300 ${style.footer}`}
          >
            <div className="truncate text-sm font-medium text-inherit">
              {user.email}
            </div>
            <div className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#1769e0]">
              {effectivePartnerRole} · Partner access
            </div>
            <button
              type="button"
              onClick={signOut}
              className="mt-3 flex w-full items-center justify-center rounded-md border border-slate-200 bg-white py-1.5 text-center text-xs font-semibold text-slate-600 transition-all duration-300 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
            >
              Sign Out Account
            </button>
          </div>
        </aside>

        {/* Content Portal */}
        <main
          className={`min-w-0 flex-1 overflow-y-auto p-4 pb-8 transition-colors duration-300 sm:p-6 lg:p-8 ${style.main}`}
        >
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
