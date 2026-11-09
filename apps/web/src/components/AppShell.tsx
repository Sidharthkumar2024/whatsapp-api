"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import { SignInNotice } from "./SignInNotice";
import { platformAppHref } from "../lib/platformOrigins";
import {
  api,
  fetchCurrencySettings,
  fetchCustomerProductAccess,
  fetchLanguageSettings,
  updateCurrencyPreference,
  updateLanguagePreference,
  type CustomerProductAccessResponse,
  type TenantCurrencySettings,
  type TenantLanguageSettings,
} from "../lib/api";
import {
  BarChart3,
  BadgeCheck,
  Bell,
  BookOpen,
  Bot,
  GitBranch,
  Share2,
  ShoppingBag,
  Building2,
  ArrowRightLeft,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Coins,
  CreditCard,
  FileText,
  Globe,
  Headphones,
  Inbox,
  Languages,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Mail,
  Megaphone,
  Instagram,
  Menu,
  MessageCircle,
  MessageSquare,
  Package,
  Plug,
  Search,
  Settings,
  Sparkles,
  Star,
  QrCode,
  Tag,
  UserCircle,
  Users,
  WalletCards,
  Workflow,
  Zap,
  X,
  type LucideIcon,
} from "lucide-react";
import { activeHrefFromPath } from "../lib/navActive";
import { ImpersonationBanner } from "./ImpersonationBanner";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { CurrencySwitcher } from "./CurrencySwitcher";
import { GlobalAnnouncement } from "./GlobalAnnouncement";
import { useI18n } from "../i18n/I18nProvider";

type RoleName =
  | "SUPER_ADMIN"
  | "WHITE_LABEL_ADMIN"
  | "BUSINESS_ADMIN"
  | "TEAM_LEAD"
  | "AGENT";

export interface AppNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: RoleName[];
  feature?: string;
  product?: string;
  activeRoutes?: string[];
}

interface AppNavSection {
  label?: string;
  items: AppNavItem[];
}

const BUSINESS_ROLES: RoleName[] = ["BUSINESS_ADMIN", "TEAM_LEAD"];
const INBOX_ROLES: RoleName[] = ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"];
const ALL_DASHBOARD_ROLES: RoleName[] = [
  "SUPER_ADMIN",
  "WHITE_LABEL_ADMIN",
  "BUSINESS_ADMIN",
  "TEAM_LEAD",
  "AGENT",
];

const BUSINESS_NAV_GROUPS = [
  {
    label: "Quick links",
    items: [
      { href: "/dashboard", label: "Home" },
      { href: "/dashboard/inbox", label: "Inbox" },
      { href: "/onboarding", label: "WhatsApp setup" },
    ],
  },
  {
    label: "Campaign",
    items: [
      { href: "/dashboard/campaigns", label: "Campaigns" },
      { href: "/broadcast", label: "Broadcast" },
      { href: "/dashboard/workflow-builder", label: "Drip campaign" },
      { href: "/dashboard/templates", label: "Templates" },
    ],
  },
  {
    label: "Contacts & leads",
    items: [
      { href: "/dashboard/contacts", label: "Contacts" },
      { href: "/contact-groups", label: "Contact groups" },
      { href: "/segments", label: "Segments" },
      { href: "/leads", label: "Lead pipeline" },
    ],
  },
  {
    label: "Lead Magnets",
    items: [
      { href: "/chat-widgets", label: "Website widget" },
      { href: "/qr-codes", label: "QR code" },
      { href: "/whatsapp-forms", label: "WhatsApp forms" },
    ],
  },
  {
    label: "Chat bot",
    items: [
      { href: "/chatbot", label: "Chat bot" },
      { href: "/flows", label: "Flows" },
      { href: "/settings/custom-attributes", label: "Form fields" },
    ],
  },
  {
    label: "More",
    items: [
      { href: "/commerce", label: "E-Commerce" },
      { href: "/dashboard/integrations", label: "Integrations" },
      { href: "/dashboard/wallet", label: "Payments" },
    ],
  },
  {
    label: "Account",
    items: [
      { href: "/channels", label: "Setup" },
      { href: "/dashboard/billing", label: "Billing" },
      { href: "/dashboard/analytics", label: "Message analytics" },
      { href: "/audit-logs", label: "API logs" },
      { href: "/webhooks", label: "Webhooks" },
      { href: "/developer", label: "Meta Direct APIs" },
      { href: "/whatsapp-settings", label: "Foundation" },
      { href: "/settings/teams", label: "Team" },
      { href: "/dashboard/settings", label: "Settings" },
    ],
  },
] as const;

const SUPER_ADMIN_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard" },
      { href: "/tenants", label: "Customers" },
      { href: "/partner-overview", label: "Partners" },
    ],
  },
  {
    label: "WhatsApp",
    items: [
      { href: "/whatsapp-api", label: "WhatsApp API" },
      { href: "/display-name-status", label: "Display name status" },
      { href: "/wallets", label: "Transactions" },
      { href: "/rates", label: "WhatsApp rates" },
      { href: "/number-migrations", label: "Number migrations" },
      { href: "/recharge-requests", label: "Recharge requests" },
    ],
  },
  {
    label: "Billing",
    items: [
      { href: "/plan-pricing", label: "Pricing defaults" },
      { href: "/billing", label: "Plans & billing" },
      { href: "/products", label: "Products" },
      { href: "/currency-rates", label: "Currency rates" },
      { href: "/payments", label: "Payment gateways" },
    ],
  },
  {
    label: "Reports",
    items: [
      { href: "/platform-health", label: "Platform health" },
      { href: "/platform-monitor", label: "Platform monitor" },
      { href: "/provider-routes", label: "Provider incidents" },
      { href: "/platform-operations", label: "Backup & releases" },
      { href: "/audit-logs", label: "Audit logs" },
    ],
  },
  {
    label: "Management",
    items: [
      { href: "/languages", label: "Languages" },
      { href: "/cms", label: "Website & legal pages" },
      { href: "/platform-staff", label: "Platform staff" },
      { href: "/platform-support", label: "Support console" },
      { href: "/domains", label: "White-label domains" },
    ],
  },
  {
    label: "Developer",
    items: [
      { href: "/secret-vault", label: "API keys" },
      { href: "/storage-config", label: "Object storage" },
      { href: "/google-login-config", label: "Google login" },
      { href: "/smtp-config", label: "Email / SMTP" },
    ],
  },
] as const;

const PLATFORM_OPERATOR_NAV: Record<
  "OPERATIONS" | "FINANCE" | "SUPPORT",
  ReadonlySet<string>
> = {
  OPERATIONS: new Set([
    "/dashboard",
    "/tenants",
    "/partner-overview",
    "/whatsapp-api",
    "/display-name-status",
    "/number-migrations",
    "/platform-health",
    "/platform-monitor",
    "/provider-routes",
    "/platform-operations",
    "/audit-logs",
    "/platform-settings",
    "/platform-staff",
    "/platform-support",
    "/domains",
    "/secret-vault",
    "/storage-config",
    "/google-login-config",
    "/smtp-config",
  ]),
  FINANCE: new Set([
    "/dashboard",
    "/partner-overview",
    "/wallets",
    "/rates",
    "/recharge-requests",
    "/plan-pricing",
    "/billing",
    "/products",
    "/currency-rates",
    "/payments",
    "/audit-logs",
    "/platform-staff",
  ]),
  SUPPORT: new Set([
    "/dashboard",
    "/tenants",
    "/partner-overview",
    "/number-migrations",
    "/platform-monitor",
    "/audit-logs",
    "/platform-staff",
    "/platform-support",
  ]),
};

export const APP_NAV_SECTIONS: AppNavSection[] = [
  {
    label: "Workspace",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: LayoutDashboard,
        roles: ALL_DASHBOARD_ROLES,
      },
      {
        href: "/onboarding",
        label: "Setup Wizard",
        icon: ClipboardList,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/dashboard/inbox",
        label: "Inbox",
        icon: Inbox,
        roles: INBOX_ROLES,
        product: "inbox",
        activeRoutes: ["/inbox", "/agent/inbox"],
      },
      {
        href: "/channels",
        label: "Channels",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
        product: "inbox",
      },
      {
        href: "/webchat",
        label: "Web chat widget",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
        product: "inbox",
      },
      {
        href: "/kanban",
        label: "Kanban Board",
        icon: LayoutGrid,
        roles: INBOX_ROLES,
        product: "inbox",
        activeRoutes: ["/kanban"],
      },
      {
        href: "/follow-ups",
        label: "Follow-ups",
        icon: ClipboardList,
        roles: INBOX_ROLES,
      },
      {
        href: "/agent-tasks",
        label: "Agent Tasks",
        icon: ClipboardList,
        roles: INBOX_ROLES,
        activeRoutes: ["/agent-tasks"],
      },
      {
        href: "/dashboard/contacts",
        label: "Contacts",
        icon: Users,
        roles: BUSINESS_ROLES,
        product: "contacts",
        activeRoutes: ["/contacts"],
      },
      {
        href: "/contact-groups",
        label: "Contact Groups",
        icon: Users,
        roles: BUSINESS_ROLES,
        product: "contacts",
        activeRoutes: ["/contact-groups"],
      },
      {
        href: "/segments",
        label: "Segments",
        icon: Tag,
        roles: BUSINESS_ROLES,
        product: "contacts",
        activeRoutes: ["/segments"],
      },
      {
        href: "/dashboard/campaigns",
        label: "Campaigns",
        icon: Megaphone,
        roles: BUSINESS_ROLES,
        feature: "campaigns",
        product: "campaigns",
        activeRoutes: ["/campaigns"],
      },
      {
        href: "/broadcast",
        label: "Broadcast",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
        feature: "campaigns",
        product: "campaigns",
        activeRoutes: ["/broadcast"],
      },
      {
        href: "/review-requests",
        label: "Ask for Reviews",
        icon: Star,
        roles: BUSINESS_ROLES,
        feature: "campaigns",
        product: "campaigns",
        activeRoutes: ["/review-requests"],
      },
      {
        href: "/sms",
        label: "SMS Gateway",
        icon: Megaphone,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/sms"],
      },
      {
        href: "/email-marketing",
        label: "Email Marketing",
        icon: Mail,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/email-marketing"],
      },
      {
        href: "/instagram",
        label: "Instagram",
        icon: Instagram,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/instagram"],
      },
      {
        href: "/qr-codes",
        label: "QR Codes",
        icon: QrCode,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/qr-codes"],
      },
      {
        href: "/whatsapp-forms",
        label: "WhatsApp Forms",
        icon: ClipboardList,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/whatsapp-forms"],
      },
      {
        href: "/chat-widgets",
        label: "Chat Widget",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/chat-widgets"],
      },
      {
        href: "/social",
        label: "Social",
        icon: Share2,
        roles: BUSINESS_ROLES,
        product: "social_scheduling",
        activeRoutes: ["/social"],
      },
      {
        href: "/commerce",
        label: "Commerce",
        icon: ShoppingBag,
        roles: BUSINESS_ROLES,
        product: "commerce",
        activeRoutes: ["/commerce"],
      },
      {
        href: "/dashboard/templates",
        label: "Templates",
        icon: FileText,
        roles: BUSINESS_ROLES,
        product: "templates",
        activeRoutes: ["/templates"],
      },
    ],
  },
  {
    label: "Automation",
    items: [
      {
        href: "/chatbot",
        label: "Chatbot",
        icon: Bot,
        roles: BUSINESS_ROLES,
        feature: "flows",
        product: "chatbot_builder",
        activeRoutes: ["/chatbot"],
      },
      {
        href: "/flows",
        label: "Flow Builder",
        icon: GitBranch,
        roles: BUSINESS_ROLES,
        feature: "flows",
        product: "chatbot_builder",
        activeRoutes: ["/flows"],
      },
      {
        href: "/dashboard/workflow-builder",
        label: "Workflow Builder",
        icon: Workflow,
        roles: BUSINESS_ROLES,
        product: "workflow_builder",
        activeRoutes: ["/drip-sequences"],
      },
      {
        href: "/dashboard/ai-agents",
        label: "AI Agents",
        icon: Bot,
        roles: BUSINESS_ROLES,
        feature: "aiAgents",
        product: "ai_agents",
        activeRoutes: ["/ai-agents"],
      },
      {
        href: "/ai-receptionist",
        label: "AI Receptionist",
        icon: Sparkles,
        roles: BUSINESS_ROLES,
        feature: "aiAgents",
      },
      {
        href: "/call-assistants",
        label: "AI Call Assistants",
        icon: Headphones,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/call-assistants"],
      },
      {
        href: "/ai-studio",
        label: "AI Studio",
        icon: Sparkles,
        roles: BUSINESS_ROLES,
        feature: "aiStudio",
        product: "ai_studio",
      },
      {
        href: "/ai-usage",
        label: "AI Usage Report",
        icon: BarChart3,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/ai-usage"],
      },
      {
        href: "/ai-visibility",
        label: "AI Visibility",
        icon: Sparkles,
        roles: BUSINESS_ROLES,
        feature: "aiStudio",
      },
      {
        href: "/managed-services",
        label: "Managed",
        icon: Zap,
        roles: BUSINESS_ROLES,
      },
    ],
  },
  {
    label: "Operations",
    items: [
      {
        href: "/dashboard/wallet",
        label: "Wallet / Recharge",
        icon: WalletCards,
        roles: ["SUPER_ADMIN", "WHITE_LABEL_ADMIN", "BUSINESS_ADMIN"],
        product: "wallet",
        activeRoutes: ["/wallets"],
      },
      {
        href: "/dashboard/billing",
        label: "Plan / Billing",
        icon: CreditCard,
        roles: ["WHITE_LABEL_ADMIN", "BUSINESS_ADMIN"],
      },
      {
        href: "/dashboard/products",
        label: "My Products",
        icon: Package,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/dashboard/analytics",
        label: "Analytics",
        icon: BarChart3,
        roles: ["SUPER_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD"],
        product: "analytics",
      },
      {
        href: "/nps",
        label: "NPS Surveys",
        icon: Star,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/team-performance",
        label: "Team Performance",
        icon: UserCircle,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/reports/overview",
        label: "Inbox Reports",
        icon: BarChart3,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
        activeRoutes: ["/reports"],
      },
      {
        href: "/dashboard/integrations",
        label: "Integrations",
        icon: Plug,
        roles: BUSINESS_ROLES,
        product: "developer_hub",
        activeRoutes: ["/developer", "/webhooks", "/whatsapp-settings"],
      },
      {
        href: "/webhooks",
        label: "Webhooks",
        icon: Workflow,
        roles: BUSINESS_ROLES,
        product: "developer_hub",
      },
      {
        href: "/developer",
        label: "Meta Direct APIs",
        icon: Settings,
        roles: BUSINESS_ROLES,
        product: "developer_hub",
      },
      {
        href: "/whatsapp-settings",
        label: "Foundation",
        icon: MessageCircle,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/dashboard/settings",
        label: "Settings",
        icon: Settings,
        roles: ALL_DASHBOARD_ROLES,
      },
      {
        href: "/dashboard/support",
        label: "Support",
        icon: LifeBuoy,
        roles: ALL_DASHBOARD_ROLES,
        product: "support",
      },
    ],
  },
  {
    label: "More",
    items: [
      {
        href: "/leads",
        label: "Leads",
        icon: CreditCard,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/canned-replies",
        label: "Canned Replies",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/help-center",
        label: "Help Center",
        icon: BookOpen,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/settings/teams",
        label: "Teams",
        icon: Users,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/settings/labels",
        label: "Labels",
        icon: Tag,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/settings/custom-attributes",
        label: "Form Fields",
        icon: LayoutGrid,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/settings/macros",
        label: "Macros",
        icon: Zap,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/settings/automation",
        label: "Automation",
        icon: Workflow,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/settings/business-hours",
        label: "Business Hours",
        icon: Calendar,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/knowledge-base",
        label: "Knowledge Base",
        icon: BookOpen,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/autopilot",
        label: "Autopilot",
        icon: Zap,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/ai-segment",
        label: "AI Segments",
        icon: Sparkles,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/ai-providers",
        label: "AI Providers",
        icon: Bot,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/cdp",
        label: "Customer Data",
        icon: UserCircle,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      {
        href: "/audit-logs",
        label: "Audit Logs",
        icon: ClipboardList,
        roles: ["SUPER_ADMIN", "BUSINESS_ADMIN", "WHITE_LABEL_ADMIN"],
      },
      {
        href: "/compliance",
        label: "Compliance",
        icon: Headphones,
        roles: ["SUPER_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD"],
        feature: "complianceFirewall",
        product: "compliance",
      },
    ],
  },
  {
    label: "Platform",
    items: [
      {
        href: "/tenants",
        label: "Tenants",
        icon: Users,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/partner-overview",
        label: "Partners",
        icon: Building2,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/partner-commissions",
        label: "Commissions",
        icon: Coins,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/plan-pricing",
        label: "Pricing Defaults",
        icon: CreditCard,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/billing",
        label: "Plans & Billing",
        icon: CreditCard,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/products",
        label: "Products",
        icon: Package,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/platform-health",
        label: "Health",
        icon: BarChart3,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/platform-monitor",
        label: "Monitor",
        icon: Bell,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/provider-routes",
        label: "Provider Incidents",
        icon: GitBranch,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/platform-operations",
        label: "Backup & Releases",
        icon: Workflow,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/whatsapp-api",
        label: "WhatsApp API",
        icon: Settings,
        roles: ["SUPER_ADMIN"],
        activeRoutes: ["/platform-settings"],
      },
      {
        href: "/display-name-status",
        label: "Display Name Status",
        icon: BadgeCheck,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/admin-review-requests",
        label: "Review Requests",
        icon: Star,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/recharge-requests",
        label: "Recharge requests",
        icon: WalletCards,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/payments",
        label: "Payments",
        icon: CreditCard,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/wallets",
        label: "Transactions",
        icon: WalletCards,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/rates",
        label: "WhatsApp rates",
        icon: ClipboardList,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/currency-rates",
        label: "Currency rates",
        icon: Coins,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/languages",
        label: "Languages",
        icon: Languages,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/number-migrations",
        label: "Number migrations",
        icon: ArrowRightLeft,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/cms",
        label: "Website & Auth",
        icon: FileText,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/ai-prompts",
        label: "AI Prompts",
        icon: Sparkles,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/ai-template-categories",
        label: "AI Categories",
        icon: ClipboardList,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/ai-routing",
        label: "AI Routing",
        icon: Workflow,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/credit-rules",
        label: "Credit Engine",
        icon: Coins,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/secret-vault",
        label: "API Keys",
        icon: Settings,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/storage-config",
        label: "Object Storage (S3/R2)",
        icon: Settings,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/google-login-config",
        label: "Google Login (SSO)",
        icon: Globe,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/smtp-config",
        label: "Email / SMTP",
        icon: Inbox,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/platform-staff",
        label: "Platform Staff",
        icon: Users,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/platform-support",
        label: "Support Console",
        icon: LifeBuoy,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/managed-services",
        label: "Managed Services",
        icon: Package,
        roles: ["SUPER_ADMIN"],
      },
    ],
  },
  {
    label: "Partner",
    items: [
      {
        href: "/partner/dashboard",
        label: "Partner Dashboard",
        icon: LayoutDashboard,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/customers",
        label: "Customers",
        icon: Users,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/demos",
        label: "Demos",
        icon: Sparkles,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/commissions",
        label: "Commissions",
        icon: Coins,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/wallet",
        label: "Wallet",
        icon: WalletCards,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/proposals",
        label: "Proposals",
        icon: FileText,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/products",
        label: "Products",
        icon: Package,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/tickets",
        label: "Support tickets",
        icon: LifeBuoy,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/team",
        label: "Team",
        icon: Users,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/partner/theme",
        label: "Branding & theme",
        icon: Sparkles,
        roles: ["WHITE_LABEL_ADMIN"],
      },
      {
        href: "/domains",
        label: "Domains",
        icon: Plug,
        roles: ["WHITE_LABEL_ADMIN", "SUPER_ADMIN"],
      },
    ],
  },
];

const BOTTOM_NAV_ITEMS = [
  "/dashboard",
  "/dashboard/inbox",
  "/dashboard/campaigns",
  "/dashboard/contacts",
  "/dashboard/wallet",
];

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

// Maps a nav label to its i18n key (nav.<slug>). The data array keeps the
// English label as the source of truth; the EN dictionary holds every
// nav.<slug>, so any untranslated locale falls back to English. This keeps
// the nav structure itself untouched (i18n lives only at the render sites).
function navKey(label: string): string {
  return (
    "nav." +
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
  );
}

function translatedNavLabel(t: (key: string) => string, label: string): string {
  const key = navKey(label);
  const translated = t(key);
  return translated === key ? label : translated;
}

// Route-match scoring lives in src/lib/navActive.ts so it can be
// unit-tested in isolation — see navActive.test.ts for the pinned
// rules (exact > prefix, longest-wins, /dashboard blocklist).

function filterSections(
  user: AuthUserPublic,
  features?: Record<string, boolean> | null,
  products?: Record<string, boolean> | null,
) {
  const isFeatureOn = (key?: string) =>
    !key || !features || features[key] !== false;
  const isProductOn = (key?: string) =>
    !key || !products || products[key] !== false;

  const filtered = APP_NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) =>
        item.roles.includes(user.role as RoleName) &&
        isFeatureOn(item.feature) &&
        isProductOn(item.product),
    ),
  })).filter((section) => section.items.length > 0);

  const byHref = new Map(
    filtered
      .flatMap((section) => section.items)
      .map((item) => [item.href, item]),
  );
  const materialize = (
    groups: ReadonlyArray<{
      label: string;
      items: ReadonlyArray<{ href: string; label: string }>;
    }>,
  ) =>
    groups
      .map((group) => ({
        label: group.label,
        items: group.items.flatMap(({ href, label }) => {
          const item = byHref.get(href);
          return item ? [{ ...item, label }] : [];
        }),
      }))
      .filter((section) => section.items.length > 0);

  if (BUSINESS_ROLES.includes(user.role as RoleName)) {
    // Customer navigation intentionally exposes the WhatsApp product only.
    // Omnichannel experiments remain routable for existing tenants, but they
    // no longer compete with the reference WhatsApp information architecture.
    return materialize(BUSINESS_NAV_GROUPS);
  }
  if (user.role === "SUPER_ADMIN") {
    // Keep the control plane focused on sellable WhatsApp operations. Lower-
    // level AI/provider screens stay reachable from Platform Settings.
    const platformRole = user.platformRole ?? "OWNER";
    const visibleGroups =
      platformRole === "OWNER" || platformRole === "AUDITOR"
        ? SUPER_ADMIN_NAV_GROUPS
        : SUPER_ADMIN_NAV_GROUPS.map((group) => ({
            ...group,
            items: group.items.filter((item) =>
              PLATFORM_OPERATOR_NAV[platformRole].has(item.href),
            ),
          }));
    return materialize(visibleGroups);
  }
  return filtered;
}

function pageTitleFromPath(pathname: string, sections: AppNavSection[]) {
  const findLabel = (source: AppNavSection[]) => {
    const href = activeHrefFromPath(pathname, source);
    if (!href) return null;
    return (
      source
        .flatMap((section) => section.items)
        .find((item) => item.href === href)?.label ?? null
    );
  };

  // Resolve the best-scoring route instead of returning the first prefix
  // match. This keeps /whatsapp-settings titled "Foundation" rather than the
  // broader "Integrations" parent and also covers screens intentionally not
  // promoted into a role's compact sidebar.
  const label = findLabel(sections) ?? findLabel(APP_NAV_SECTIONS);
  if (label) return label;
  return "Dashboard";
}

export function NavItem({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: AppNavItem;
  active: boolean;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const Icon = item.icon;
  const label = translatedNavLabel(t, item.label);
  return (
    <Link
      href={platformAppHref(item.href)}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      data-nav-href={item.href}
      data-nav-active={active ? "true" : "false"}
      onClick={onNavigate}
      className={cn(
        "group flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-all duration-150",
        collapsed && "justify-center px-0",
        active
          ? "bg-[#eaf2ff] text-[#1769e0] shadow-[inset_3px_0_0_#1769e0]"
          : "text-[#687789] hover:bg-[#f5f8fc] hover:text-[#182333]",
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 flex-none",
          active
            ? "text-[#1769e0]"
            : "text-[#8090a2] group-hover:text-[#1769e0]",
        )}
      />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
}

function NavigationGroup({
  section,
  sectionIndex,
  activeHref,
  defaultOpen,
  idPrefix,
  onNavigate,
}: {
  section: AppNavSection;
  sectionIndex: number;
  activeHref: string | null;
  defaultOpen: boolean;
  idPrefix: string;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const sectionActive = section.items.some((item) => item.href === activeHref);
  const [open, setOpen] = useState(defaultOpen || sectionActive);
  const sectionLabel = translatedNavLabel(t, section.label ?? "Workspace");
  const panelId = `${idPrefix}-${sectionIndex}-${(section.label ?? "workspace")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}`;

  useEffect(() => {
    if (sectionActive) setOpen(true);
  }, [sectionActive]);

  return (
    <section
      className={cn(
        "rounded-xl border transition-colors",
        sectionActive
          ? "border-[#d8e5f5] bg-[#f8fbff]"
          : "border-transparent bg-transparent",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex min-h-10 w-full items-center justify-between rounded-xl px-3 py-2 text-left transition",
          open ? "text-[#182333]" : "text-[#687789] hover:bg-[#f4f7fb]",
        )}
      >
        <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
          {sectionLabel}
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#edf2f7] px-1.5 py-0.5 text-[10px] font-bold text-[#718096]">
            {section.items.length}
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 text-[#8090a2] transition-transform duration-200",
              open && "rotate-180 text-[#1769e0]",
            )}
          />
        </span>
      </button>
      {open && (
        <div id={panelId} className="space-y-1 px-1.5 pb-1.5">
          {section.items.map((item) => (
            <NavItem
              key={item.href}
              item={item}
              active={item.href === activeHref}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function Sidebar({
  sections,
  activeHref,
  collapsed,
  onToggleCollapsed,
  user,
  signOut,
}: {
  sections: AppNavSection[];
  activeHref: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  user: AuthUserPublic;
  signOut: () => void;
}) {
  return (
    <aside
      className={cn(
        "hidden border-r border-[#e3eaf2] bg-white md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:flex-col",
        collapsed ? "md:w-20" : "md:w-72",
      )}
    >
      <div
        className={cn(
          "flex h-16 items-center border-b border-[#e3eaf2] px-4",
          collapsed ? "justify-center" : "justify-between gap-3",
        )}
      >
        <Link href={platformAppHref("/dashboard")} className="flex min-w-0 items-center gap-3">
          <span className="nx-brand-orb inline-flex h-9 w-9 flex-none items-center justify-center rounded-xl text-white">
            <MessageCircle className="h-[18px] w-[18px]" />
          </span>
          {!collapsed && (
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[15px] font-extrabold tracking-[-0.03em] text-[#182333]">
                NexaFlow
              </span>
              <span className="nx-mono truncate text-[8px] font-semibold text-[#8090a2]">
                {user.role === "SUPER_ADMIN"
                  ? "Super admin"
                  : "WhatsApp workspace"}
              </span>
            </span>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="Collapse sidebar"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {collapsed && (
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label="Expand sidebar"
          className="mx-auto mt-3 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      )}

      <nav className="nx-scroll flex-1 space-y-2 overflow-y-auto px-3 py-4">
        {sections.map((section, sectionIndex) => {
          if (collapsed) {
            return (
              <div key={section.label ?? sectionIndex} className="space-y-0.5">
                {section.items.map((item) => (
                  <NavItem
                    key={item.href}
                    item={item}
                    active={item.href === activeHref}
                    collapsed
                  />
                ))}
              </div>
            );
          }
          return (
            <NavigationGroup
              key={section.label ?? sectionIndex}
              section={section}
              sectionIndex={sectionIndex}
              activeHref={activeHref}
              defaultOpen={sectionIndex < 2}
              idPrefix="desktop-nav"
            />
          );
        })}
      </nav>

      {/* Upgrade card (editorial design) — a customer upsell. Hidden when
          collapsed and never shown to platform admins. */}
      {!collapsed && user.role !== "SUPER_ADMIN" && (
        <div className="px-3 pb-2">
          <Link
            href={platformAppHref("/dashboard/billing")}
            className="block overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#29263f] to-[#1c1b29] p-4 text-white shadow-medium transition hover:border-[#6f66df]/50"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#a7a1ff]">
              <Sparkles className="h-3.5 w-3.5" />
              Upgrade
            </div>
            <p className="mt-1.5 text-sm font-bold leading-snug">
              Unlock AI Receptionist &amp; grid tracking
            </p>
            <span className="mt-3 inline-flex rounded-lg bg-[#6d62e4] px-3 py-1.5 text-xs font-bold text-white">
              See plans
            </span>
          </Link>
        </div>
      )}

      <div className="border-t border-[#e3eaf2] p-3">
        <SidebarUserCard collapsed={collapsed} user={user} signOut={signOut} />
      </div>
    </aside>
  );
}

function SidebarUserCard({
  collapsed,
  user,
  signOut,
}: {
  collapsed: boolean;
  user: AuthUserPublic;
  signOut: () => void;
}) {
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={signOut}
        title="Log out"
        className="flex h-10 w-full items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]"
      >
        <LogOut className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-[#e3eaf2] bg-[#f8fafc] p-3">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#5c52d6] text-sm font-black text-white shadow-sm">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-[#182333]">
            {user.name}
          </div>
          <div className="truncate text-xs text-[#7b8998]">{user.email}</div>
        </div>
      </div>
      <button
        type="button"
        onClick={signOut}
        className="mt-3 inline-flex h-8 w-full items-center justify-center gap-2 rounded-lg border border-[#dfe7ef] bg-white text-xs font-semibold text-[#687789] hover:border-[#c9d8e8] hover:text-[#1769e0]"
      >
        <LogOut className="h-3.5 w-3.5" />
        Log out
      </button>
    </div>
  );
}

export function MobileDrawer({
  open,
  sections,
  activeHref,
  onClose,
  user,
  signOut,
  currencySettings,
  onCurrencyChange,
  currencyLocked,
  onLocaleChange,
  languageLocked,
}: {
  open: boolean;
  sections: AppNavSection[];
  activeHref: string | null;
  onClose: () => void;
  user: AuthUserPublic;
  signOut: () => void;
  currencySettings?: TenantCurrencySettings | null;
  onCurrencyChange?: (currencyCode: string) => void;
  currencyLocked?: boolean;
  onLocaleChange?: (locale: string) => void;
  languageLocked?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        "fixed inset-0 z-50 md:hidden",
        open ? "pointer-events-auto" : "pointer-events-none",
      )}
      aria-hidden={!open}
    >
      <button
        type="button"
        aria-label="Close navigation overlay"
        onClick={onClose}
        className={cn(
          "absolute inset-0 bg-slate-950/45 transition-opacity",
          open ? "opacity-100" : "opacity-0",
        )}
      />
      <aside
        className={cn(
          "absolute left-0 top-0 flex h-full w-[min(88vw,22rem)] flex-col bg-white text-[#182333] shadow-2xl transition-transform duration-200",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#e3eaf2] px-4">
          <Link
            href={platformAppHref("/dashboard")}
            onClick={onClose}
            className="flex items-center gap-3"
          >
            <span className="nx-brand-orb inline-flex h-9 w-9 items-center justify-center rounded-xl text-white">
              <MessageCircle className="h-[18px] w-[18px]" />
            </span>
            <span className="text-sm font-black text-[#182333]">
              NexaFlow AI
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-2 overflow-y-auto px-3 py-4">
          {sections.map((section, sectionIndex) => (
            <NavigationGroup
              key={section.label ?? sectionIndex}
              section={section}
              sectionIndex={sectionIndex}
              activeHref={activeHref}
              defaultOpen={sectionIndex === 0}
              idPrefix="mobile-nav"
              onNavigate={onClose}
            />
          ))}
        </nav>

        <div className="border-t border-[#e3eaf2] p-4">
          <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#e3eaf2] bg-[#f8fafc] px-3 py-2 text-[#536273]">
            <span className="text-xs font-semibold">Currency</span>
            <CurrencySwitcher
              value={currencySettings?.setting.currencyCode ?? "INR"}
              currencies={currencySettings?.currencies ?? []}
              onCurrencyChange={onCurrencyChange}
              disabled={currencyLocked}
              className="max-w-[9rem]"
            />
          </div>
          <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#e3eaf2] bg-[#f8fafc] px-3 py-2 text-[#536273]">
            <span className="text-xs font-semibold">
              {t("common.language")}
            </span>
            <LocaleSwitcher
              onLocaleChange={onLocaleChange}
              disabled={languageLocked}
              className="max-w-[9rem]"
            />
          </div>
          <div className="mb-3 text-xs text-[#7b8998]">
            Signed in as{" "}
            <span className="font-semibold text-[#182333]">{user.name}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              signOut();
            }}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#5c52d6] text-sm font-semibold text-white hover:bg-[#6d62e4]"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      </aside>
    </div>
  );
}

export function Topbar({
  title,
  user,
  navItems,
  onOpenMenu,
  signOut,
  currencySettings,
  onCurrencyChange,
  currencyLocked,
  onLocaleChange,
  languageLocked,
  walletCredits,
}: {
  title: string;
  user: AuthUserPublic;
  navItems: AppNavItem[];
  onOpenMenu: () => void;
  signOut: () => void;
  currencySettings?: TenantCurrencySettings | null;
  onCurrencyChange?: (currencyCode: string) => void;
  currencyLocked?: boolean;
  onLocaleChange?: (locale: string) => void;
  languageLocked?: boolean;
  walletCredits?: number | null;
}) {
  const { t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const uniqueItems = Array.from(
      new Map(navItems.map((item) => [item.href, item])).values(),
    );
    if (!query) return uniqueItems.slice(0, 10);
    return uniqueItems
      .filter((item) =>
        `${item.label} ${item.href}`.toLowerCase().includes(query),
      )
      .slice(0, 10);
  }, [navItems, searchQuery]);

  useEffect(() => {
    if (!searchOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
  };

  return (
    <header className="sticky top-0 z-20 border-b border-[#e4e4eb] bg-white/88 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#e4e4eb] bg-white text-[#454550] shadow-sm hover:bg-[#f4f4f8] md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="nx-display truncate text-lg text-[#17171f] sm:text-xl">
            {title}
          </div>
          <div className="hidden text-[11px] capitalize text-[#8b8b97] sm:block">
            {user.role.replaceAll("_", " ").toLowerCase()}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-haspopup="dialog"
          className="hidden min-w-[15rem] items-center gap-2 rounded-xl border border-[#e4e4eb] bg-[#f8f8fb] px-3 py-2 text-left text-sm text-[#747481] transition hover:border-[#cbc9ec] hover:bg-white lg:flex"
        >
          <Search className="h-4 w-4 text-[#9696a3]" />
          <span className="flex-1">Search pages and tools</span>
          <span className="rounded-md border border-[#dedee7] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#8b8b97]">
            Menu
          </span>
        </button>

        {/* Customer wallet controls do not belong in the platform-admin chrome. */}
        {user.role !== "SUPER_ADMIN" && (
          <>
            <Link
              href={platformAppHref("/dashboard/wallet")}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#dedcff] bg-[#f2f1ff] px-3 text-xs font-bold text-[#5147c3] hover:border-[#c9c5fb]"
            >
              <Coins className="h-4 w-4" />
              {typeof walletCredits === "number"
                ? `${walletCredits.toLocaleString()} credits`
                : (currencySettings?.setting.currencyCode ?? "Wallet")}
            </Link>
            <Link
              href={platformAppHref("/dashboard/billing")}
              className="hidden h-10 items-center gap-2 rounded-xl bg-[#17171f] px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#292934] lg:inline-flex"
            >
              <Zap className="h-4 w-4" />
              Buy credits
            </Link>
          </>
        )}

        <button
          type="button"
          aria-label="Notifications"
          className="hidden h-10 w-10 items-center justify-center rounded-xl border border-[#e4e4eb] bg-white text-[#5c5c68] hover:bg-[#f4f4f8] md:inline-flex"
        >
          <Bell className="h-4 w-4" />
        </button>

        <LocaleSwitcher
          onLocaleChange={onLocaleChange}
          disabled={languageLocked}
          className="hidden md:inline-flex"
        />

        <CurrencySwitcher
          value={currencySettings?.setting.currencyCode ?? "INR"}
          currencies={currencySettings?.currencies ?? []}
          onCurrencyChange={onCurrencyChange}
          disabled={currencyLocked}
          className="hidden w-[5.75rem] md:inline-flex"
        />

        <UserMenu user={user} signOut={signOut} />
      </div>

      {searchOpen && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[10vh]">
          <button
            type="button"
            aria-label="Close page search"
            onClick={closeSearch}
            className="absolute inset-0 bg-[#111827]/45 backdrop-blur-sm"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Search pages and tools"
            className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-white/70 bg-white shadow-[0_32px_100px_rgba(15,23,42,.28)]"
          >
            <div className="flex items-center gap-3 border-b border-[#e8edf3] px-5 py-4">
              <Search className="h-5 w-5 text-[#5c52d6]" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("common.searchPlaceholder")}
                aria-label="Search pages and tools"
                className="min-w-0 flex-1 bg-transparent text-base text-[#182333] outline-none placeholder:text-[#9aa7b5]"
              />
              <button
                type="button"
                onClick={closeSearch}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#182333]"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2">
              {searchResults.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={platformAppHref(item.href)}
                    onClick={closeSearch}
                    className="group flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-[#f5f8fc]"
                  >
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0efff] text-[#5c52d6] group-hover:bg-[#e4e1ff]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-[#182333]">
                        {translatedNavLabel(t, item.label)}
                      </span>
                      <span className="block truncate text-xs text-[#8a98a8]">
                        {item.href}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#aab4bf] group-hover:text-[#5c52d6]" />
                  </Link>
                );
              })}
              {searchResults.length === 0 && (
                <div className="px-4 py-10 text-center">
                  <p className="text-sm font-semibold text-[#182333]">
                    No matching page
                  </p>
                  <p className="mt-1 text-xs text-[#8a98a8]">
                    Try a feature name such as Inbox, Team, Billing, or
                    Templates.
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </header>
  );
}

export function UserMenu({
  user,
  signOut,
}: {
  user: AuthUserPublic;
  signOut: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Open profile menu"
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#e4e4eb] bg-white text-[#5c5c68] shadow-sm hover:bg-[#f4f4f8]"
      >
        <UserCircle className="h-5 w-5" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-[#e4e4eb] bg-white p-2 shadow-[0_24px_70px_rgba(18,18,26,.16)]">
          <div className="px-3 py-2">
            <div className="truncate text-sm font-semibold text-slate-950">
              {user.name}
            </div>
            <div className="truncate text-xs text-slate-500">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-950"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

export function BottomNav({
  items,
  activeHref,
}: {
  items: AppNavItem[];
  activeHref: string | null;
}) {
  const { t } = useI18n();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e4e4eb] bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_rgba(18,18,26,0.08)] backdrop-blur md:hidden">
      <div className="mx-auto grid h-16 max-w-md grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.href === activeHref;
          return (
            <Link
              key={item.href}
              href={platformAppHref(item.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-semibold",
                active
                  ? "text-slate-950"
                  : "text-slate-500 hover:text-slate-900",
              )}
            >
              <Icon
                className={cn(
                  "h-5 w-5",
                  active ? "text-[#5c52d6]" : "text-slate-400",
                )}
              />
              <span className="max-w-full truncate">
                {t(navKey(item.label)).split(" ")[0]}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AppShell({
  user,
  features,
  products,
  signOut,
  children,
}: {
  user: AuthUserPublic;
  features?: Record<string, boolean> | null;
  products?: Record<string, boolean> | null;
  signOut: () => void;
  children: ReactNode;
}) {
  const { t, configureLanguages } = useI18n();
  const pathname = usePathname() ?? "/";
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [languageSettings, setLanguageSettings] =
    useState<TenantLanguageSettings | null>(null);
  const [currencySettings, setCurrencySettings] =
    useState<TenantCurrencySettings | null>(null);
  const [productAccess, setProductAccess] =
    useState<CustomerProductAccessResponse | null>(null);
  const [walletCredits, setWalletCredits] = useState<number | null>(null);
  const resolvedFeatures = useMemo(
    () => ({
      ...(features ?? {}),
      ...(productAccess?.features ?? {}),
    }),
    [features, productAccess?.features],
  );
  const resolvedProducts = productAccess?.productsByKey ?? products;
  const sections = useMemo(
    () => filterSections(user, resolvedFeatures, resolvedProducts),
    [resolvedFeatures, resolvedProducts, user],
  );
  const flatItems = sections.flatMap((section) => section.items);
  const title = translatedNavLabel(t, pageTitleFromPath(pathname, sections));
  const activeHref = activeHrefFromPath(pathname, sections);
  const bottomItems = BOTTOM_NAV_ITEMS.map((href) =>
    flatItems.find((item) => item.href === href),
  ).filter(Boolean) as AppNavItem[];
  const languageLocked = languageSettings
    ? !languageSettings.setting.canUpdatePreference
    : false;
  const currencyLocked = currencySettings
    ? !currencySettings.setting.canUpdatePreference
    : false;

  useEffect(() => {
    if (!user.tenantId) return;
    let cancelled = false;
    void fetchCustomerProductAccess()
      .then((access) => {
        if (!cancelled) setProductAccess(access);
      })
      .catch(() => {
        // Product access is a navigation enhancement; legacy feature flags
        // still keep the shell usable if this endpoint is temporarily down.
      });
    return () => {
      cancelled = true;
    };
  }, [user.tenantId]);

  useEffect(() => {
    if (!user.tenantId) return;
    let cancelled = false;
    void fetchLanguageSettings()
      .then((settings) => {
        if (cancelled) return;
        setLanguageSettings(settings);
        configureLanguages({
          languages: settings.languages,
          preferredLocale:
            settings.setting.locale || settings.setting.languageCode,
        });
      })
      .catch(() => {
        // Keep the build-time language list when tenant settings are unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [configureLanguages, user.tenantId]);

  // Wallet credits for the header chip. Best-effort;
  // the chip just hides its number if the call fails or the role has no
  // customer wallet (SuperAdmin/partner).
  useEffect(() => {
    if (!user.tenantId) return;
    let cancelled = false;
    void api
      .get<{ primaryWallet?: { balanceCredits?: number } }>(
        "/api/v1/customer/wallets",
      )
      .then((data) => {
        if (
          !cancelled &&
          typeof data.primaryWallet?.balanceCredits === "number"
        ) {
          setWalletCredits(data.primaryWallet.balanceCredits);
        }
      })
      .catch(() => {
        /* chip degrades to a plain Wallet link */
      });
    return () => {
      cancelled = true;
    };
  }, [user.tenantId]);

  useEffect(() => {
    if (!user.tenantId) return;
    let cancelled = false;
    void fetchCurrencySettings()
      .then((settings) => {
        if (cancelled) return;
        setCurrencySettings(settings);
      })
      .catch(() => {
        // Currency controls can stay hidden when tenant settings are unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [user.tenantId]);

  const handleLocaleChange = useCallback(
    (locale: string) => {
      if (!languageSettings?.setting.canUpdatePreference) return;
      void updateLanguagePreference(locale, locale === "en" ? "en-IN" : locale)
        .then((settings) => {
          setLanguageSettings(settings);
          configureLanguages({
            languages: settings.languages,
            preferredLocale:
              settings.setting.locale || settings.setting.languageCode,
          });
        })
        .catch(() => {
          // The local switch already succeeded; a later reload will fall back
          // to the last saved tenant preference if the save could not complete.
        });
    },
    [configureLanguages, languageSettings?.setting.canUpdatePreference],
  );

  const handleCurrencyChange = useCallback(
    (currencyCode: string) => {
      if (!currencySettings?.setting.canUpdatePreference) return;
      const previousSettings = currencySettings;
      const nextCurrency = currencySettings.currencies.find(
        (currency) => currency.code === currencyCode,
      );
      if (nextCurrency) {
        setCurrencySettings({
          ...currencySettings,
          setting: {
            ...currencySettings.setting,
            currencyCode: nextCurrency.code,
            symbol: nextCurrency.symbol,
            minorUnit: nextCurrency.minorUnit,
          },
        });
      }
      void updateCurrencyPreference(currencyCode)
        .then((settings) => setCurrencySettings(settings))
        .catch(() => {
          setCurrencySettings(previousSettings);
        });
    },
    [currencySettings],
  );

  return (
    <div
      className="min-h-screen bg-[#f7f7fa]"
      data-active-href={activeHref ?? ""}
    >
      <ImpersonationBanner />
      <SignInNotice />
      <Sidebar
        sections={sections}
        activeHref={activeHref}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        user={user}
        signOut={signOut}
      />
      <MobileDrawer
        open={drawerOpen}
        sections={sections}
        activeHref={activeHref}
        onClose={() => setDrawerOpen(false)}
        user={user}
        signOut={signOut}
        currencySettings={currencySettings}
        onCurrencyChange={handleCurrencyChange}
        currencyLocked={currencyLocked}
        onLocaleChange={handleLocaleChange}
        languageLocked={languageLocked}
      />

      <div
        className={cn(
          "min-h-screen",
          sidebarCollapsed ? "md:pl-20" : "md:pl-72",
        )}
      >
        <Topbar
          title={title}
          user={user}
          navItems={flatItems}
          onOpenMenu={() => setDrawerOpen(true)}
          signOut={signOut}
          currencySettings={currencySettings}
          onCurrencyChange={handleCurrencyChange}
          currencyLocked={currencyLocked}
          onLocaleChange={handleLocaleChange}
          languageLocked={languageLocked}
          walletCredits={walletCredits}
        />
        <main
          className={cn(
            "ag-content px-4 pb-28 pt-6 sm:px-6 lg:px-8 md:pb-10",
            "mx-auto max-w-7xl",
          )}
        >
          <GlobalAnnouncement />
          {children}
        </main>
      </div>

      <BottomNav items={bottomItems} activeHref={activeHref} />
    </div>
  );
}
