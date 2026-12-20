"use client";

import Image from "next/image";
import Link from "next/link";
import { COMPANY_BRAND, PRODUCT_NAME } from "../lib/brand";
import { FEATURE_DISCOVERY, featureDiscoveryStatus, featurePreviewHref, type FeatureDiscoveryStatus } from "../lib/featureDiscovery";
import { FeatureStatusBadge } from "./FeatureStatusBadge";
import { showPlatformLink } from "../lib/platformNavigation";
import { isMetaPublicRouteVisible } from "../lib/metaPublicAvailability";
import { channelEnabled, channelRouteEnabled, SUPPORTED_CHANNELS } from "../lib/channelAvailability";
import { usePathname } from "next/navigation";
import { useWorkspaceMenu } from "./WorkspaceMenu";
import type { ReactNode } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import { SignInNotice } from "./SignInNotice";
import "../styles/console.css";
import "../styles/superAdminPolish.css";
import "../styles/customerToolPresentation.css";
import { useCustomerToolPresentation } from "../hooks/useCustomerToolPresentation";
import { customerToolRouteVisible, DEFAULT_CUSTOMER_TOOL_POLICY, type CustomerToolPolicy } from "../lib/customerToolPresentation";
import { inboxDestination, platformAppHref } from "../lib/platformOrigins";
import {
  api,
  AUTH_TOKEN_CHANGED_EVENT,
  browserSessionIsCurrent,
  captureBrowserSession,
  fetchCurrencySettings,
  fetchLanguageSettings,
  updateCurrencyPreference,
  updateLanguagePreference,
  type CustomerProductAccessResponse,
  type TenantCurrencySettings,
  type TenantLanguageSettings,
  READ_ONLY_REASON_KEY,
} from "../lib/api";
import {
  BarChart3,
  BadgeCheck,
  Bell,
  KeyRound,
  ShieldCheck,
  BookOpen,
  Bot,
  GitBranch,
  Share2,
  ShoppingBag,
  Building2,
  ArrowRightLeft,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Coins,
  CreditCard,
  FileBarChart2,
  FileText,
  Globe,
  Headphones,
  Inbox,
  KanbanSquare,
  Languages,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Mail,
  Megaphone,
  Instagram,
  Youtube,
  Menu,
  MessageCircle,
  MessageSquare,
  Package,
  Plug,
  Search,
  Send,
  Settings,
  Smartphone,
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
  Gift,
} from "lucide-react";
import { activeHrefFromPath } from "../lib/navActive";
import { ImpersonationBanner } from "./ImpersonationBanner";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { CurrencySwitcher } from "./CurrencySwitcher";
import { GlobalAnnouncement } from "./GlobalAnnouncement";
import { useI18n } from "../i18n/I18nProvider";
import { HEADER_ICON_ACTION, HeaderInbox, HeaderNotifications, UserMenu } from "./HeaderAccountActions";
import { HeaderPageHelp } from "./HeaderPageHelp";
import { HeaderWhatsAppNumbers } from "./HeaderWhatsAppNumbers";
import { PortalAppearance, usePortalAppearance } from "./PortalAppearance";
import { AiCommandBar } from "./AiCommandBar";
import { NavigationPendingIcon } from "./NavigationPendingIcon";
import { PagePinButton, PinnedPageNavigationProvider, usePinnedPages } from "./PinnedPageNavigation";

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
  discoveryStatus?: FeatureDiscoveryStatus;
}

interface AppNavSection {
  label?: string;
  items: AppNavItem[];
}

const BUSINESS_ROLES: RoleName[] = ["BUSINESS_ADMIN", "TEAM_LEAD"];
const INBOX_ROLES: RoleName[] = ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"];
const WORKSPACE_SIDEBAR_ACTION = "inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-[#2c443a] bg-[#172c24] text-[#b4cfc2] transition-colors hover:bg-[#20382e] hover:text-white active:bg-[#244438] focus-visible:outline-2 focus-visible:outline-[#8dd9b7]";
const WORKSPACE_TOPBAR_ACTION = HEADER_ICON_ACTION;
const ALL_DASHBOARD_ROLES: RoleName[] = [
  "SUPER_ADMIN",
  "WHITE_LABEL_ADMIN",
  "BUSINESS_ADMIN",
  "TEAM_LEAD",
  "AGENT",
];

// Pages mount their own shell. Retain only the navigation viewport between
// those mounts; content and authorization are still loaded by the new page.
const sidebarPositions = new Map<string, number>();
function rememberSidebarPosition(identity: string, top: number) {
  sidebarPositions.delete(identity);
  sidebarPositions.set(identity, top);
  if (sidebarPositions.size > 20) sidebarPositions.delete(sidebarPositions.keys().next().value!);
}

const BUSINESS_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Home" },
      { href: "/needs-attention", label: "Needs attention" },
      { href: "/dashboard/analytics", label: "Analytics & Reports" },
    ],
  },
  {
    label: "Conversations",
    items: [
      { href: "/dashboard/inbox", label: "Inbox" },
      { href: "/channels", label: "Connected channels" },
      { href: "/webchat", label: "Website live chat" },
      { href: "/canned-replies", label: "Quick replies" },
      { href: "/kanban", label: "Chats by label" },
      { href: "/agent-tasks", label: "Team tasks" },
      { href: "/settings/teams", label: "Agents & roles" },
    ],
  },
  {
    label: "Marketing",
    items: [
      { href: "/dashboard/campaigns", label: "Campaigns" },
      { href: "/dashboard/templates", label: "Templates" },
      { href: "/sms", label: "SMS marketing" },
      { href: "/email-marketing", label: "Email marketing" },
      { href: "/social", label: "Social publishing" },
      { href: "/youtube", label: "YouTube" },
    ],
  },
  {
    label: "Ads & growth",
    items: [
      { href: "/ads-planner", label: "Ads planner" },
      { href: "/meta-ads", label: "Meta Ads" },
      { href: "/whatsapp-ads", label: "WhatsApp Ads" },
      { href: "/google-ads", label: "Google Ads" },
      { href: "/review-requests", label: "Ask for Reviews" },
    ],
  },
  {
    label: "Audience & CRM",
    items: [
      { href: "/dashboard/contacts", label: "Contacts" },
      { href: "/contact-groups", label: "Contact groups" },
      { href: "/pipelines", label: "Sales pipeline" },
      { href: "/appointments", label: "Appointments" },
      { href: "/follow-ups", label: "Follow-ups" },
      { href: "/cdp", label: "Customer data" },
    ],
  },
  {
    label: "AI & Automation",
    items: [
      { href: "/chatbot", label: "Chatbots & flows" },
      { href: "/instagram/chatbots", label: "Instagram chatbot" },
      { href: "/instagram", label: "Comment to DM" },
      { href: "/dashboard/ai-agents", label: "AI agents" },
      { href: "/knowledge-base", label: "Knowledge bases" },
      { href: "/ai-providers", label: "AI providers" },
      { href: "/ai-studio", label: "AI Studio" },
      { href: "/ai-usage", label: "AI usage & limits" },
      { href: "/dashboard/workflow-builder", label: "Drip sequences" },
      { href: "/autopilot", label: "Autopilot" },
      { href: "/ai-segment", label: "AI segments" },
      { href: "/settings/automation", label: "Auto-assign rules" },
      { href: "/settings/auto-replies", label: "Welcome & away" },
      { href: "/auto-reminders", label: "Auto reminders" },
      { href: "/settings/business-hours", label: "Business hours" },
      { href: "/whatsapp-forms", label: "WhatsApp forms" },
      { href: "/settings/custom-attributes", label: "Form fields" },
      { href: "/settings/macros", label: "Macros" },
    ],
  },
  {
    label: "Voice",
    items: [
      { href: "/calling", label: "Calls & numbers" },
      { href: "/call-assistants", label: "AI call assistants" },
      { href: "/ai-receptionist", label: "AI receptionist" },
    ],
  },
  {
    label: "Commerce & Growth",
    items: [
      { href: "/commerce", label: "Commerce" },
      { href: "/integrations/shopify", label: "Shopify hub" },
      { href: "/retention", label: "Customer retention" },
      { href: "/dashboard/integrations", label: "Integrations" },
      { href: "/chat-widgets", label: "Growth tools" },
      { href: "/qr-codes", label: "Links & QR codes" },
    ],
  },
  {
    label: "Account",
    items: [
      { href: "/whatsapp-numbers", label: "WhatsApp numbers" },
      { href: "/whatsapp-settings", label: "WhatsApp setup" },
      { href: "/dashboard/billing", label: "Billing" },
      { href: "/refer", label: "Refer & earn" },
      { href: "/developer", label: "Developer" },
      { href: "/webhooks", label: "Webhooks" },
      { href: "/dashboard/settings", label: "Account profile" },
      { href: "/settings/whatsapp-notifications", label: "WhatsApp notifications" },
      { href: "/security", label: "Security" },
      { href: "/settings/support-access", label: "Support access" },
      { href: "/audit-logs", label: "Audit logs" },
      { href: "/compliance", label: "Compliance" },
      { href: "/dashboard/support", label: "Support" },
    ],
  },
] as const;

const SUPER_ADMIN_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard" },
      { href: "/tenants", label: "Customers" },
      { href: "/white-label-customers", label: "White-label customers" },
      { href: "/partner-overview", label: "Partners" },
      { href: "/partner-health", label: "Partner health" },
      { href: "/trials", label: "Trials" },
      { href: "/partner-applications", label: "Partner applications" },
    ],
  },
  {
    label: "Plans & Commerce",
    items: [
      { href: "/billing", label: "Plans & billing" },
      { href: "/partner-tiers", label: "Partner tiers" },
      { href: "/plan-pricing", label: "Commercial pricing" },
      { href: "/products", label: "Product access" },
      { href: "/payments", label: "Payment gateways" },
      { href: "/invoices", label: "Invoices" },
      { href: "/wallets", label: "Wallet transactions" },
      { href: "/recharge-requests", label: "Recharge requests" },
      { href: "/credit-rules", label: "Credit rules" },
      { href: "/rates", label: "WhatsApp rates" },
      { href: "/currency-rates", label: "Currency rates" },
      { href: "/partner-commissions", label: "Partner commissions" },
      { href: "/customer-referrals", label: "Refer & earn payouts" },
    ],
  },
  {
    label: "Business setup",
    items: [
      { href: "/platform-settings", label: "WhatsApp setup" },
      { href: "/template-starters", label: "Template library" },
      { href: "/chatbot-starters", label: "Chatbot starters" },
      { href: "/display-name-status", label: "Display names" },
      { href: "/number-migrations", label: "Number migrations" },
      { href: "/domains", label: "Custom domains" },
      { href: "/storage-config", label: "Media storage" },
    ],
  },
  {
    label: "AI & Content",
    items: [
      { href: "/ai-routing", label: "AI routing & defaults" },
      { href: "/ai-providers", label: "AI providers" },
      { href: "/ai-prompts", label: "AI prompts" },
      { href: "/ai-template-categories", label: "AI categories" },
      { href: "/cms", label: "Website & sign-in content" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/platform-health", label: "Platform health" },
      { href: "/platform-monitor", label: "Platform monitor" },
      { href: "/provider-routes", label: "Provider incidents" },
      { href: "/platform-operations", label: "Backup & releases" },
      { href: "/platform-support", label: "Customer support" },
      { href: "/audit-logs", label: "Audit logs" },
    ],
  },
  {
    label: "Account setup",
    items: [
      { href: "/platform-staff", label: "Platform staff" },
      { href: "/smtp-config", label: "Email delivery" },
      { href: "/google-login-config", label: "Google sign-in" },
      { href: "/secret-vault", label: "Secret vault" },
      { href: "/languages", label: "Languages" },
    ],
  },
] as const;

export const APP_NAV_SECTIONS: AppNavSection[] = [
  {
    label: "Portal",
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
      { href: "/needs-attention", label: "Needs attention", icon: Bell, roles: BUSINESS_ROLES },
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
        href: "/telegram",
        label: "Telegram",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
        product: "inbox",
      },
      {
        href: "/kanban",
        label: "Chats by label",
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
        href: "/dashboard/campaigns",
        label: "Campaigns",
        icon: Megaphone,
        roles: BUSINESS_ROLES,
        feature: "campaigns",
        product: "campaigns",
        activeRoutes: ["/campaigns", "/broadcast"],
      },
      {
        href: "/broadcast",
        label: "Broadcast",
        icon: Send,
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
        roles: ["BUSINESS_ADMIN"],
        activeRoutes: ["/sms"],
      },
      {
        href: "/email-marketing",
        label: "Email Marketing",
        icon: Mail,
        roles: ["BUSINESS_ADMIN"],
        activeRoutes: ["/email-marketing"],
      },
      {
        href: "/instagram",
        label: "Instagram",
        icon: Instagram,
        roles: ["BUSINESS_ADMIN"],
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
        roles: ["BUSINESS_ADMIN"],
        activeRoutes: ["/whatsapp-forms"],
      },
      {
        href: "/chat-widgets",
        label: "Chat Widget",
        icon: MessageSquare,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/chat-widgets", "/qr-codes"],
      },
      { href: "/ads-planner", label: "Ads planner", icon: Megaphone, roles: BUSINESS_ROLES, feature: "adsIntegration" },
      { href: "/meta-ads", label: "Meta Ads", icon: Megaphone, roles: BUSINESS_ROLES },
      { href: "/whatsapp-ads", label: "WhatsApp Ads", icon: Megaphone, roles: BUSINESS_ROLES, feature: "adsIntegration" },
      { href: "/google-ads", label: "Google Ads", icon: Megaphone, roles: BUSINESS_ROLES },
      { href: "/calling", label: "Calls & numbers", icon: Headphones, roles: ["BUSINESS_ADMIN"] },
      { href: "/retention", label: "Customer retention", icon: Users, roles: BUSINESS_ROLES, feature: "retentionEngine" },
      {
        href: "/social",
        label: "Social",
        icon: Share2,
        roles: ["BUSINESS_ADMIN"],
        product: "social_scheduling",
        activeRoutes: ["/social"],
      },
      {
        href: "/youtube",
        label: "YouTube",
        icon: Youtube,
        roles: ["BUSINESS_ADMIN"],
        product: "social_scheduling",
        activeRoutes: ["/youtube"],
      },
      {
        href: "/commerce",
        label: "Commerce",
        icon: ShoppingBag,
        roles: ["BUSINESS_ADMIN"],
        product: "commerce",
        activeRoutes: ["/commerce"],
      },
      {
        href: "/integrations/shopify",
        label: "Shopify hub",
        icon: ShoppingBag,
        roles: ["BUSINESS_ADMIN"],
        feature: "integrations",
        product: "developer_hub",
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
        label: "Automation",
        icon: Bot,
        roles: ["BUSINESS_ADMIN"],
        feature: "flows",
        product: "chatbot_builder",
        activeRoutes: ["/chatbot", "/flows"],
      },
      {
        href: "/instagram/chatbots",
        label: "Instagram chatbot",
        icon: Instagram,
        roles: BUSINESS_ROLES,
        activeRoutes: ["/instagram/chatbots"],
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
        roles: ["BUSINESS_ADMIN"],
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
        href: "/refer",
        label: "Refer & earn",
        icon: Gift,
        roles: ["BUSINESS_ADMIN"],
      },
      {
        href: "/dashboard/analytics",
        label: "Analytics",
        icon: BarChart3,
        roles: ["SUPER_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD"],
        product: "analytics",
        activeRoutes: ["/reports"],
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
        icon: FileBarChart2,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
        activeRoutes: ["/reports"],
      },
      {
        href: "/dashboard/integrations",
        label: "Integrations",
        icon: Plug,
        roles: ["BUSINESS_ADMIN"],
        product: "developer_hub",
        activeRoutes: ["/developer", "/webhooks", "/whatsapp-settings"],
      },
      {
        href: "/webhooks",
        label: "Webhooks",
        icon: Workflow,
        roles: ["BUSINESS_ADMIN"],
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
        href: "/whatsapp-numbers",
        label: "WhatsApp numbers",
        icon: Smartphone,
        roles: ["BUSINESS_ADMIN"],
      },
      {
        href: "/whatsapp-settings",
        label: "WhatsApp setup",
        icon: Settings,
        roles: ["BUSINESS_ADMIN"],
      },
      {
        href: "/dashboard/settings",
        label: "Account profile",
        icon: UserCircle,
        roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
      },
      { href: "/settings/whatsapp-notifications", label: "WhatsApp notifications", icon: Bell, roles: BUSINESS_ROLES },
      { href: "/security", label: "Security", icon: ShieldCheck, roles: BUSINESS_ROLES },
      { href: "/settings/support-access", label: "Support access", icon: KeyRound, roles: ["BUSINESS_ADMIN"] },
      {
        href: "/dashboard/support",
        label: "Support",
        icon: LifeBuoy,
        roles: ["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN"],
        product: "support",
      },
    ],
  },
  {
    label: "More",
    items: [
      {
        href: "/pipelines",
        label: "Sales pipeline",
        icon: KanbanSquare,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/appointments",
        label: "Appointments",
        icon: CalendarDays,
        roles: BUSINESS_ROLES,
      },
      {
        href: "/canned-replies",
        label: "Quick replies",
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
        label: "Agents & roles",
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
        href: "/auto-reminders",
        label: "Auto reminders",
        icon: Calendar,
        roles: ["BUSINESS_ADMIN"],
        feature: "flows",
      },
      {
        href: "/settings/auto-replies",
        label: "Welcome & away",
        icon: MessageCircle,
        roles: ["BUSINESS_ADMIN"],
        feature: "flows",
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
        roles: ["SUPER_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD"],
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
        href: "/white-label-customers",
        label: "White-label customers",
        icon: Building2,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/trials",
        label: "Trials",
        icon: ClipboardList,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/partner-applications",
        label: "Partner applications",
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
        href: "/partner-health",
        label: "Partner health",
        icon: BarChart3,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/partner-commissions",
        label: "Commissions",
        icon: Coins,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/customer-referrals",
        label: "Refer & earn payouts",
        icon: Gift,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/plan-pricing",
        label: "Pricing Defaults",
        icon: CreditCard,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/partner-tiers",
        label: "Partner tiers",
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
        href: "/invoices",
        label: "Invoices",
        icon: FileText,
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
        href: "/platform-settings",
        label: "WhatsApp setup",
        icon: Settings,
        roles: ["SUPER_ADMIN"],
        activeRoutes: ["/whatsapp-api"],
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
        href: "/template-starters",
        label: "Template library",
        icon: FileText,
        roles: ["SUPER_ADMIN"],
      },
      {
        href: "/chatbot-starters",
        label: "Chatbot starters",
        icon: Workflow,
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
        href: "/partner/plan",
        label: "Partner plan",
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
  "/dashboard/billing",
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
  presentation: CustomerToolPolicy = DEFAULT_CUSTOMER_TOOL_POLICY,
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
        (item.href !== "/instagram/chatbots" ||
          isFeatureOn("flows") && isProductOn("chatbot_builder") ||
          isFeatureOn("aiAgents") && isProductOn("ai_agents")) &&
        (user.role === "SUPER_ADMIN" || customerToolRouteVisible(item.href, presentation)) &&
        isMetaPublicRouteVisible(item.href) &&
        channelRouteEnabled(features, item.href) &&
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
          const item = byHref.get(href) ?? (href === "/dashboard/analytics" ? byHref.get("/reports/overview") : undefined);
          return item ? [{ ...item, label }] : [];
        }),
      }))
      .filter((section) => section.items.length > 0);

  const discoverySection: AppNavSection = {
    label: "Feature previews",
    items: FEATURE_DISCOVERY.map((item) => ({
      href: item.slug === "calling" && BUSINESS_ROLES.includes(user.role as RoleName) ? "/whatsapp-calls" : featurePreviewHref(item.slug), label: item.title, icon: item.slug === "calling" ? Headphones : Sparkles,
      roles: [user.role as RoleName], discoveryStatus: featureDiscoveryStatus(item.slug) ?? item.status,
    })),
  };
  if (BUSINESS_ROLES.includes(user.role as RoleName)) {
    // Existing executable destinations retain every role, product and provider filter above.
    return [...materialize(BUSINESS_NAV_GROUPS), discoverySection];
  }
  if (user.role === "SUPER_ADMIN") {
    return [...materialize(SUPER_ADMIN_NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter(({ href }) => showPlatformLink(user.platformRole, href)),
    }))), discoverySection];
  }
  if (user.role === "WHITE_LABEL_ADMIN") return [...filtered, discoverySection];
  return user.role === "AGENT"
    ? filtered.map((section) => section.label === "Portal" ? { ...section, label: "Agent Portal" } : section)
    : filtered;
}

function pageTitleFromPath(pathname: string, sections: AppNavSection[]) {
  if (pathname === "/onboarding") return "Business account setup";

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
  workspace,
  onNavigate,
}: {
  item: AppNavItem;
  active: boolean;
  collapsed?: boolean;
  workspace?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const Icon = item.icon;
  const label = translatedNavLabel(t, item.label);
  return (
    <div className="flex items-center gap-0.5">
    <Link
      href={platformAppHref(item.href)}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      data-nav-href={item.href}
      data-nav-active={active ? "true" : "false"}
      onClick={onNavigate}
      className={cn(
        "group flex min-w-0 flex-1 items-center font-medium",
        workspace ? "h-8 gap-2.5 rounded-[10px] text-[13px] transition-colors motion-reduce:transition-none" : "h-10 gap-3 rounded-xl text-sm transition-colors duration-150 motion-reduce:transition-none",
        collapsed ? "justify-center" : "px-3",
        workspace
          ? active
            ? "bg-[#244438] text-[#e1f8ed]"
            : "text-[#b8cbc2] hover:bg-[#20382e] hover:text-white"
          : active
          ? "bg-[#eaf8f1] text-[#126248] shadow-[inset_3px_0_0_#168362]"
          : "text-[#687789] hover:bg-[#f5f8fc] hover:text-[#182333]",
      )}
    >
      <NavigationPendingIcon icon={Icon}
        className={cn(
          "h-4 w-4 flex-none",
          workspace
            ? active ? "text-[#98e2bf]" : "text-[#8fa99d] group-hover:text-[#c6ecdb]"
            : active
            ? "text-[#126248]"
            : "text-[#8090a2] group-hover:text-[#1769e0]",
        )}
      />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && item.discoveryStatus && <FeatureStatusBadge status={item.discoveryStatus} compact />}
    </Link>
    {!collapsed && <PagePinButton href={item.href} label={label} workspace={workspace} />}
    </div>
  );
}

function NavigationGroup({
  section,
  sectionIndex,
  activeHref,
  defaultOpen,
  idPrefix,
  workspace,
  onNavigate,
}: {
  section: AppNavSection;
  sectionIndex: number;
  activeHref: string | null;
  defaultOpen: boolean;
  idPrefix: string;
  workspace?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const sectionActive = section.items.some((item) => item.href === activeHref);
  const [open, setOpen] = useState(workspace ? false : defaultOpen || sectionActive);
  const sectionLabel = translatedNavLabel(t, section.label ?? "Portal");
  const panelId = `${idPrefix}-${sectionIndex}-${(section.label ?? "workspace")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}`;

  useEffect(() => {
    if (!workspace && sectionActive) setOpen(true);
  }, [sectionActive,workspace]);

  return (
    <section
      className={cn(
        "rounded-xl border transition-colors",
        workspace ? "border-transparent" : sectionActive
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
          "flex w-full items-center justify-between px-3 text-left",
          workspace
            ? "min-h-8 rounded-[10px] text-[#9bb8ac] transition-colors hover:bg-[#20382e] hover:text-[#d9eee2] active:bg-[#244438] focus-visible:outline-2 focus-visible:outline-[#8dd9b7]"
            : cn("min-h-10 rounded-xl py-2 transition", open ? "text-[#182333]" : "text-[#687789] hover:bg-[#f4f7fb]"),
        )}
      >
        <span className={workspace ? "text-[10px] font-semibold uppercase tracking-[0.11em]" : "text-[11px] font-bold uppercase tracking-[0.12em]"}>
          {sectionLabel}
        </span>
        <span className="flex items-center gap-2">
          {!workspace && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#edf2f7] px-1.5 py-0.5 text-[10px] font-bold text-[#718096]">
              {section.items.length}
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            strokeWidth={2.25}
            className={cn(
              "size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
              !workspace && "text-[#8090a2]",
              open && (workspace ? "rotate-180" : "rotate-180 text-[#1769e0]"),
            )}
          />
        </span>
      </button>
      {open && (
        <div id={panelId} className={workspace ? "space-y-0.5" : "space-y-1 px-1.5 pb-1.5"}>
          {section.items.map((item) => (
            <NavItem
              key={item.href}
              item={item}
              active={item.href === activeHref}
              workspace={workspace}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function PinnedNavigation({ activeHref, workspace, onNavigate, idPrefix }: { activeHref: string | null; workspace: boolean; onNavigate?: () => void; idPrefix: string }) {
  const pins = usePinnedPages();
  if (!pins?.items.length) return null;
  return <div aria-label="Pinned pages">
    <NavigationGroup section={{ label: "Pinned pages", items: pins.items }} sectionIndex={-1} activeHref={activeHref} defaultOpen idPrefix={idPrefix} workspace={workspace} onNavigate={onNavigate} />
    <p className={`px-3 pb-2 text-[10px] ${workspace ? "text-[#b8cbc2]" : "text-[#536273]"}`}>{pins.temporary ? "Shortcuts kept for this visit only." : "Shortcuts saved in this browser."}</p>
  </div>;
}

export function Sidebar({
  sections,
  menuLauncher,
  activeHref,
  collapsed,
  onToggleCollapsed,
  user,
  signOut,
}: {
  sections: AppNavSection[];
  menuLauncher?: ReactNode;
  activeHref: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  user: AuthUserPublic;
  signOut: () => void;
}) {
  const workspace = BUSINESS_ROLES.includes(user.role);
  const navigation = useRef<HTMLElement>(null);
  const identity = `${user.tenantId}:${user.id}:${user.role}:${collapsed ? "collapsed" : "expanded"}`;
  useLayoutEffect(() => {
    const element = navigation.current;
    if (element) element.scrollTop = sidebarPositions.get(identity) ?? 0;
  }, [identity, collapsed, sections]);
  return (
    <aside data-portal-sidebar
      className={cn(
        "hidden border-r md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:flex-col",
        workspace ? "border-[#25382f] bg-[#101f1a]" : "border-[#e3eaf2] bg-white",
        workspace ? collapsed ? "md:w-16" : "md:w-[228px]" : collapsed ? "md:w-20" : "md:w-72",
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center border-b px-4",
          workspace ? "h-14 border-[#25382f] bg-[#11221d]" : "h-16 border-[#e3eaf2]",
          collapsed ? "justify-center" : "justify-between gap-3",
        )}
      >
        <Link href={platformAppHref("/dashboard")} aria-label={`${PRODUCT_NAME} dashboard`} className="flex min-w-0 items-center gap-3">
          <Image src="/brand/nexadly-mark.png" alt="" width={workspace ? 30 : 36} height={workspace ? 30 : 36} className="flex-none" />
          {!collapsed && (
            <span className="flex min-w-0 flex-col leading-tight">
              <span className={cn("truncate text-[15px] font-extrabold tracking-[-0.03em]", workspace ? "text-[#f0f8f3]" : "text-[#182333]")}>
                {PRODUCT_NAME}
              </span>
              <span className={cn("truncate font-semibold", workspace ? "text-[10px] text-[#9bb8ac]" : "nx-mono text-[8px] text-[#8090a2]")}>
                {user.role === "SUPER_ADMIN"
                  ? "Super Admin"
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
            title="Collapse sidebar"
            className={workspace ? WORKSPACE_SIDEBAR_ACTION : "inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]"}
          >
            <ChevronLeft aria-hidden="true" strokeWidth={2.25} className="size-4 rtl:rotate-180" />
          </button>
        )}
      </div>

      {collapsed && (
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label="Expand sidebar"
          title="Expand sidebar"
          className={cn("mx-auto mt-3", workspace ? WORKSPACE_SIDEBAR_ACTION : "inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]")}
        >
          <ChevronRight aria-hidden="true" strokeWidth={2.25} className="size-4 rtl:rotate-180" />
        </button>
      )}

      <nav ref={navigation} onScroll={(event) => rememberSidebarPosition(identity, event.currentTarget.scrollTop)} aria-label={user.role === "SUPER_ADMIN" ? "Super Admin navigation" : "Portal navigation"} className={cn("nx-scroll flex-1 overflow-y-auto", workspace ? "space-y-2 px-2 py-3" : "space-y-2 px-3 py-4")}>
        {!collapsed && menuLauncher}
        {!collapsed && <PinnedNavigation activeHref={activeHref} workspace={workspace} idPrefix="desktop-pinned-nav" />}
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
                    workspace={workspace}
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
              defaultOpen={workspace || sectionIndex < 2}
              idPrefix="desktop-nav"
              workspace={workspace}
            />
          );
        })}
      </nav>

      {!collapsed && user.role === "WHITE_LABEL_ADMIN" && (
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

      <div className={cn("border-t", workspace ? "border-[#25382f] p-2.5" : "border-[#e3eaf2] p-3")}>
        <SidebarUserCard collapsed={collapsed} user={user} signOut={signOut} workspace={workspace} />
      </div>
    </aside>
  );
}

function SidebarUserCard({
  collapsed,
  user,
  signOut,
  workspace,
}: {
  collapsed: boolean;
  user: AuthUserPublic;
  signOut: () => void;
  workspace: boolean;
}) {
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={signOut}
        title="Log out"
        aria-label="Log out"
        className={cn("nx-button-danger", workspace ? `mx-auto ${WORKSPACE_SIDEBAR_ACTION}` : "flex h-10 w-full items-center justify-center rounded-lg")}
      >
        <LogOut className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div className={cn("border", workspace ? "rounded-[10px] border-[#2c4438] bg-[#172c24] p-2.5" : "rounded-2xl border-[#e3eaf2] bg-[#f8fafc] p-3")}>
      <div className="flex items-center gap-3">
        <span className={cn("inline-flex shrink-0 items-center justify-center text-sm font-black text-white", workspace ? "h-8 w-8 rounded-[10px] bg-[#0b8560]" : "h-9 w-9 rounded-xl bg-[#5c52d6] shadow-sm")}>
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <div className={cn("truncate text-sm font-semibold", workspace ? "text-[#eff9f2]" : "text-[#182333]")}>
            {user.name}
          </div>
          <div className={cn("truncate text-xs", workspace ? "text-[#9bb8ac]" : "text-[#7b8998]")}>{user.email}</div>
        </div>
      </div>
      <button
        type="button"
        onClick={signOut}
        className={cn("nx-button-danger inline-flex h-8 w-full items-center justify-center gap-2 rounded-lg border text-xs font-semibold", workspace ? "mt-2" : "mt-3")}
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
  menuLauncher,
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
  menuLauncher?: ReactNode;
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
  const workspace = BUSINESS_ROLES.includes(user.role);
  const navigationDialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = navigationDialog.current;
    if (!dialog) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    if (desktop.matches) { onClose(); return; }
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    closeButton.current?.focus();
    const closeOnDesktop = () => { if (desktop.matches) onClose(); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      if (dialog.open) dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open, onClose]);
  const preferenceRow = cn(
    "mb-3 flex items-center justify-between gap-3 rounded-[10px] border px-3 py-2",
    workspace ? "border-[#2c4438] bg-[#172c24] text-[#c1d7cc]" : "border-[#e3eaf2] bg-[#f8fafc] text-[#536273]",
  );
  return (
    <dialog
      ref={navigationDialog}
      aria-label="Portal navigation"
      aria-modal="true"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className={cn(
        "fixed inset-0 z-50 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0 md:hidden",
        open ? "pointer-events-auto" : "pointer-events-none",
      )}
      aria-hidden={!open}
      inert={!open}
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
      <aside data-portal-sidebar
        className={cn(
          "absolute left-0 top-0 flex h-full flex-col shadow-2xl transition-transform duration-200",
          workspace ? "w-[min(88vw,286px)] bg-[#101f1a] text-[#eff9f2]" : "w-[min(88vw,22rem)] bg-white text-[#182333]",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className={cn("flex shrink-0 items-center justify-between border-b px-4", workspace ? "h-14 border-[#25382f] bg-[#11221d]" : "h-16 border-[#e3eaf2]")}>
          <Link
            href={platformAppHref("/dashboard")}
            onClick={onClose}
            className="flex items-center gap-3"
          >
            <Image src="/brand/nexadly-mark.png" alt="" width={workspace ? 30 : 36} height={workspace ? 30 : 36} />
            <span className="flex flex-col leading-tight">
              <span className={cn("text-sm font-black", workspace ? "text-[#eff9f2]" : "text-[#182333]")}>{PRODUCT_NAME}</span>
              <span className={workspace ? "text-[10px] text-[#9bb8ac]" : "text-xs text-[#526274]"}>WhatsApp workspace</span>
            </span>
          </Link>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className={workspace ? WORKSPACE_SIDEBAR_ACTION : "inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#8090a2] hover:bg-[#f3f6fa] hover:text-[#1769e0]"}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label={user.role === "SUPER_ADMIN" ? "Super Admin navigation" : "Portal navigation"} className={cn("flex-1 space-y-2 overflow-y-auto", workspace ? "px-2 py-3" : "px-3 py-4")}>
          {menuLauncher}
          <PinnedNavigation activeHref={activeHref} workspace={workspace} onNavigate={onClose} idPrefix="mobile-pinned-nav" />
          {sections.map((section, sectionIndex) => (
            <NavigationGroup
              key={section.label ?? sectionIndex}
              section={section}
              sectionIndex={sectionIndex}
              activeHref={activeHref}
              defaultOpen={workspace || sectionIndex === 0}
              idPrefix="mobile-nav"
              workspace={workspace}
              onNavigate={onClose}
            />
          ))}
        </nav>

        <div className={cn("border-t p-4", workspace ? "border-[#25382f]" : "border-[#e3eaf2]")}>
          <div className={preferenceRow}>
            <span className="text-xs font-semibold">Currency</span>
            <CurrencySwitcher
              value={currencySettings?.setting.currencyCode ?? "INR"}
              currencies={currencySettings?.currencies ?? []}
              onCurrencyChange={onCurrencyChange}
              disabled={currencyLocked}
              className="max-w-[9rem]"
            />
          </div>
          <div className={preferenceRow}>
            <span className="text-xs font-semibold">
              {t("common.language")}
            </span>
            <LocaleSwitcher
              onLocaleChange={onLocaleChange}
              disabled={languageLocked}
              className="max-w-[9rem]"
            />
          </div>
          <div className={cn("mb-3 text-xs", workspace ? "text-[#9bb8ac]" : "text-[#7b8998]")}>
            Signed in as{" "}
            <span className={cn("font-semibold", workspace ? "text-[#eff9f2]" : "text-[#182333]")}>{user.name}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              signOut();
            }}
            className="nx-button nx-button-danger w-full"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      </aside>
    </dialog>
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
  whatsAppEnabled = true,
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
  whatsAppEnabled?: boolean;
}) {
  const { t } = useI18n();
  const workspace = BUSINESS_ROLES.includes(user.role);
  const pathname = usePathname() ?? "/";
  const inbox = inboxDestination(user.role, true);
  const canOpenSupport = user.role === "BUSINESS_ADMIN" && navItems.some(({ href }) => href === "/dashboard/support");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchDialog = useRef<HTMLDialogElement>(null);
  const openSearch = useCallback(() => {
    const dialog = searchDialog.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setSearchOpen(true);
  }, []);
  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const uniqueItems = Array.from(
      new Map(navItems.map((item) => [item.href, item])).values(),
    );
    if (!query) return uniqueItems.slice(0, 10);
    return uniqueItems
      .filter((item) =>
        `${item.label} ${translatedNavLabel(t, item.label)} ${item.href}`.toLowerCase().includes(query),
      )
      .slice(0, 10);
  }, [navItems, searchQuery, t]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openSearch]);

  const closeSearch = () => searchDialog.current?.close();
  const resetSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
  };

  return (
    <header data-portal-header className={cn("sticky top-0 z-20 shrink-0 border-b", workspace ? "h-14 border-[#dce6e1] bg-white" : "border-[#e4e4eb] bg-white/88 backdrop-blur-xl")}>
      <div className={cn("nx-portal-header-row flex items-center", workspace ? "h-full gap-1 px-3 sm:gap-2 sm:px-5" : "h-16 gap-3 px-4 sm:px-6 lg:px-8")}>
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          data-portal-header-action
          className={cn("md:hidden", workspace ? WORKSPACE_TOPBAR_ACTION : "inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#e4e4eb] bg-white text-[#454550] shadow-sm hover:bg-[#f4f4f8]")}
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <div className={cn("nx-portal-page-title", workspace ? "truncate text-sm font-semibold text-[#17372a]" : "nx-display truncate text-lg text-[#17171f] sm:text-xl")}>
            {title}
          </div>
          {!workspace && (
            <div className="hidden text-[11px] capitalize text-[#8b8b97] sm:block">
              {user.role.replaceAll("_", " ").toLowerCase()}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={openSearch}
          aria-label="Search pages and tools"
          data-portal-header-action
          aria-haspopup="dialog"
          aria-expanded={searchOpen}
          aria-keyshortcuts="Control+K Meta+K"
          className={cn(
            "gap-2 text-left text-sm lg:w-auto lg:justify-start lg:px-3",
            workspace ? `${WORKSPACE_TOPBAR_ACTION} lg:min-w-[12.5rem]` : "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e4e4eb] bg-[#f8f8fb] text-[#626572] transition hover:border-[#cbc9ec] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5c52d6] lg:min-w-[15rem]",
          )}
        >
          <Search className={cn("h-4 w-4", workspace ? "text-[#648478]" : "text-[#9696a3]")} />
          <span className="hidden flex-1 lg:inline">Search pages</span>
          <kbd className="hidden rounded-md border border-[#dedee7] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#626572] lg:inline">
            Ctrl / ⌘ K
          </kbd>
        </button>

        {workspace && whatsAppEnabled && <HeaderWhatsAppNumbers user={user} className={WORKSPACE_TOPBAR_ACTION} destination={pathname === "/dashboard" || pathname === "/dashboard/analytics" ? pathname : "/inbox"} />}

        {workspace && inbox && whatsAppEnabled && (
          <HeaderInbox key={`inbox:${user.tenantId}:${user.id}`} user={user} href={inbox} className={cn(WORKSPACE_TOPBAR_ACTION, "max-md:hidden")} />
        )}
        {workspace && inbox && !whatsAppEnabled && <Link href={platformAppHref(inbox)} aria-label="Open Inbox" className={WORKSPACE_TOPBAR_ACTION}><Inbox aria-hidden="true" className="h-4 w-4" /></Link>}

        {canOpenSupport && (
          <Link href={platformAppHref("/dashboard/support#support-guides-heading")} aria-label="Ask Nexadly" title="Ask Nexadly" className={cn(WORKSPACE_TOPBAR_ACTION, "max-md:hidden")}>
            <Sparkles aria-hidden="true" className="h-4 w-4" />
          </Link>
        )}

        {workspace && <HeaderPageHelp pathname={pathname} canOpenSupport={canOpenSupport} />}

        {INBOX_ROLES.includes(user.role) && <PortalAppearance />}

        {INBOX_ROLES.includes(user.role) && <HeaderNotifications key={`${user.tenantId}:${user.id}`} user={user} />}

        {user.role === "WHITE_LABEL_ADMIN" && (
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

        <LocaleSwitcher
          onLocaleChange={onLocaleChange}
          disabled={languageLocked}
          className={workspace ? "nx-workspace-select hidden md:inline-flex" : "hidden md:inline-flex"}
        />

        <CurrencySwitcher
          value={currencySettings?.setting.currencyCode ?? "INR"}
          currencies={currencySettings?.currencies ?? []}
          onCurrencyChange={onCurrencyChange}
          disabled={currencyLocked}
          className={cn("hidden w-[5.75rem] md:inline-flex", workspace && "nx-workspace-select")}
        />

        <UserMenu user={user} signOut={signOut} workspace={workspace} allowedAccountLinks={workspace ? navItems.map(({ href }) => href) : undefined} />
      </div>

      <dialog
        ref={searchDialog}
        onClose={resetSearch}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          closeSearch();
        }}
        onClick={(event) => { if (event.target === event.currentTarget) closeSearch(); }}
        aria-label="Search pages and tools"
        className="fixed inset-x-0 top-[10dvh] bottom-auto mx-auto w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl border border-[var(--nx-border,#e4e4eb)] bg-[var(--nx-surface,#fff)] text-[var(--nx-text,#182333)] shadow-2xl backdrop:bg-[#111827]/45 backdrop:backdrop-blur-sm"
      >
        <div>
            <div className="flex items-center gap-2 border-b border-[var(--nx-border,#e4e4eb)] p-3">
              <label className="nx-command-search flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-[var(--nx-border,#e4e4eb)] bg-[var(--nx-surface-raised,#f7f8fa)] px-3">
                <Search aria-hidden="true" className="size-4 shrink-0 text-[var(--ag-green-strong,#0b8560)]" />
                <input
                  autoFocus
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t("common.searchPages")}
                  aria-label="Search pages and tools"
                  className="min-w-0 flex-1 bg-transparent text-base placeholder:text-[var(--nx-muted,#65756e)]"
                />
              </label>
              <button
                type="button"
                onClick={closeSearch}
                className="nx-workspace-button inline-flex size-10 items-center justify-center rounded-xl"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[min(55dvh,27rem)] overflow-y-auto overscroll-contain p-2">
              {searchResults.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={platformAppHref(item.href)}
                    onClick={closeSearch}
                    className="nx-popover-item group flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-[var(--nx-control-selected,#edf6f1)] focus-visible:outline-offset-[-2px]"
                  >
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--nx-live-soft,#e9f5ef)] text-[var(--ag-green-strong,#0b8560)]">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">
                        {translatedNavLabel(t, item.label)}
                      </span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted,#65756e)]" />
                  </Link>
                );
              })}
              {searchResults.length === 0 && (
                <div className="px-4 py-10 text-center">
                  <p className="text-sm font-semibold">
                    No matching page
                  </p>
                  <p className="mt-1 text-xs text-[var(--nx-muted,#65756e)]">
                    Try a feature name such as Inbox, Team, Billing, or
                    Templates.
                  </p>
                </div>
              )}
            </div>
        </div>
      </dialog>
    </header>
  );
}

export function BottomNav({
  items,
  activeHref,
  inFlow = false,
}: {
  items: AppNavItem[];
  activeHref: string | null;
  inFlow?: boolean;
}) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <nav aria-label="Quick navigation" className={cn("z-30 border-t border-[#e4e4eb] bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_rgba(18,18,26,0.08)] backdrop-blur md:hidden", inFlow ? "relative shrink-0" : "fixed inset-x-0 bottom-0")}>
      <div className="mx-auto grid h-16 max-w-md auto-cols-fr grid-flow-col">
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
              <NavigationPendingIcon icon={Icon}
                className={cn(
                  "h-5 w-5",
                  active ? "text-[#5c52d6]" : "text-slate-400",
                )}
              />
              <span className="max-w-full truncate">
                {translatedNavLabel(t, item.label)}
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
  const workspace = BUSINESS_ROLES.includes(user.role);
  const customerAppearance = INBOX_ROLES.includes(user.role);
  const presentation = useCustomerToolPresentation(customerAppearance).policy;
  const appearance = usePortalAppearance();
  const portalAppearance = user.role === "SUPER_ADMIN"
    ? "light"
    : customerAppearance ? (appearance.dark ? "dark" : "light") : undefined;
  const pathname = usePathname() ?? "/";
  const inboxLayout = pathname === "/inbox" || pathname === "/dashboard/inbox";
  const builderLayout = /^\/flows\/[^/]+\/edit\/?$/.test(pathname ?? "");
  const viewportLayout = inboxLayout || builderLayout;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const [languageSettings, setLanguageSettings] =
    useState<TenantLanguageSettings | null>(null);
  const [currencySettings, setCurrencySettings] =
    useState<TenantCurrencySettings | null>(null);
  const accountIdentity = `${user.tenantId}:${user.id}:${user.role}`;
  const [loadedProductAccess, setLoadedProductAccess] =
    useState<{ identity: string; data: CustomerProductAccessResponse } | null>(null);
  const productAccess = loadedProductAccess?.identity === accountIdentity ? loadedProductAccess.data : null;
  const [walletCredits, setWalletCredits] = useState<number | null>(null);
  const resolvedFeatures = useMemo(
    () => {
      const resolved = { ...(features ?? {}), ...(productAccess?.features ?? {}) };
      // Product grants retain their legacy precedence for other features, but
      // cannot reopen a channel disabled by verified global/account access.
      for (const channel of SUPPORTED_CHANNELS) {
        if (features?.[channel.feature] === false) resolved[channel.feature] = false;
      }
      return resolved;
    },
    [features, productAccess?.features],
  );
  const resolvedProducts = productAccess?.productsByKey ?? products;
  const sections = useMemo(
    () => filterSections(user, resolvedFeatures, resolvedProducts, presentation),
    [resolvedFeatures, resolvedProducts, user, presentation],
  );
  const flatItems = sections.flatMap((section) => section.items);
  const title = translatedNavLabel(t, pageTitleFromPath(pathname, sections));
  const activeHref = activeHrefFromPath(pathname, sections);
  const menu = useWorkspaceMenu(accountIdentity,sections,activeHref,workspace);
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
    const controller = new AbortController();
    const session = captureBrowserSession();
    const invalidate = () => {
      if (browserSessionIsCurrent(session)) return;
      controller.abort();
      setLoadedProductAccess(null);
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, invalidate);
    window.addEventListener("storage", invalidate);
    void api.get<CustomerProductAccessResponse>("/api/v1/products/customer-access", { signal: controller.signal })
      .then((access) => {
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
          setLoadedProductAccess({ identity: accountIdentity, data: access });
        }
      })
      .catch(() => {
        // Product access is a navigation enhancement; legacy feature flags
        // still keep the shell usable if this endpoint is temporarily down.
      });
    return () => {
      controller.abort();
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, invalidate);
      window.removeEventListener("storage", invalidate);
    };
  }, [accountIdentity, user.tenantId]);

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

  // The white-label portal still shows its existing credit balance.
  useEffect(() => {
    if (!user.tenantId || user.role !== "WHITE_LABEL_ADMIN") return;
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
  }, [user.role, user.tenantId]);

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
    <PinnedPageNavigationProvider identity={accountIdentity} allowedItems={flatItems}>
    <div
      className={cn("nx-console", inboxLayout ? "flex h-dvh flex-col overflow-hidden" : builderLayout ? "min-h-dvh xl:flex xl:h-dvh xl:flex-col xl:overflow-hidden" : "min-h-screen", workspace ? "bg-[#f6f8f7]" : "bg-[#f7f7fa]", customerAppearance && appearance.dark && "dark")}
      data-portal-appearance={portalAppearance}
      data-portal-role={user.role}
      data-active-href={activeHref ?? ""}
      data-customer-tool-ads-planner={customerAppearance && !presentation.adsPlanner ? "hidden" : undefined}
      data-customer-tool-google-ads={customerAppearance && !presentation.googleAds ? "hidden" : undefined}
      data-customer-tool-review-requests={customerAppearance && !presentation.reviewRequests ? "hidden" : undefined}
      data-customer-tool-social={customerAppearance && !presentation.socialPublishing ? "hidden" : undefined}
    >
      <a className="nx-portal-skip-link" href="#portal-main">Skip to content</a>
      <ImpersonationBanner />
      <SignInNotice />
      {!builderLayout && <>
      {menu.editor}
      <Sidebar
        sections={menu.sections}
        menuLauncher={menu.launcher}
        activeHref={activeHref}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        user={user}
        signOut={signOut}
      />
      <MobileDrawer
        open={drawerOpen}
        sections={menu.sections}
        menuLauncher={menu.launcher}
        activeHref={activeHref}
        onClose={closeDrawer}
        user={user}
        signOut={signOut}
        currencySettings={currencySettings}
        onCurrencyChange={handleCurrencyChange}
        currencyLocked={currencyLocked}
        onLocaleChange={handleLocaleChange}
        languageLocked={languageLocked}
      />

      </>}

      <div
        className={cn(
          inboxLayout ? "flex min-h-0 flex-1 flex-col" : builderLayout ? "min-h-0 xl:flex xl:flex-1 xl:flex-col" : "min-h-screen",
          !builderLayout && (workspace ? sidebarCollapsed ? "md:pl-16" : "md:pl-[228px]" : sidebarCollapsed ? "md:pl-20" : "md:pl-72"),
        )}
      >
        {!builderLayout && (
        <Topbar
          title={title}
          user={user}
          navItems={flatItems}
          whatsAppEnabled={channelEnabled(resolvedFeatures, "WHATSAPP")}
          onOpenMenu={() => setDrawerOpen(true)}
          signOut={signOut}
          currencySettings={currencySettings}
          onCurrencyChange={handleCurrencyChange}
          currencyLocked={currencyLocked}
          onLocaleChange={handleLocaleChange}
          languageLocked={languageLocked}
          walletCredits={walletCredits}
        />
        )}
        <main
          id="portal-main"
          tabIndex={-1}
          className={cn(
            "ag-content nx-portal-content",
            inboxLayout
              ? "flex min-h-0 flex-1 flex-col"
              : builderLayout ? "min-w-0 px-2 pb-24 pt-2 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:pb-2"
              : cn("mx-auto px-4 pb-28", workspace ? "pt-4 sm:px-5 md:pb-6 lg:px-6" : "max-w-7xl pt-6 sm:px-6 md:pb-10 lg:px-8"),
          )}
        >
          {pathname === "/dashboard" && menu.welcome}
          {menu.temporary && <p role="status">Browser storage unavailable. Menu changes are temporary.</p>}
          <ReadOnlyBanner />
          <GlobalAnnouncement />
          {(user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD") && resolvedFeatures?.aiStudio !== false && !inboxLayout && !builderLayout && <AiCommandBar />}
          {children}
        </main>
      </div>

      {!builderLayout && <BottomNav items={bottomItems} activeHref={activeHref} inFlow={viewportLayout} />}
    </div>
    </PinnedPageNavigationProvider>
  );
}

/** Shown while the partner that sold this account is paused (the API refuses changes). */
function ReadOnlyBanner() {
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => {
    try {
      setReason(window.sessionStorage.getItem(READ_ONLY_REASON_KEY));
    } catch {
      setReason(null);
    }
  }, []);
  if (!reason) return null;
  return (
    <p role="status" className="mb-4 rounded-md border bg-amber-50 p-3 text-sm font-medium"
      style={{ color: "var(--nx-text)", borderColor: "var(--nx-warning)" }}>
      {reason}
    </p>
  );
}
