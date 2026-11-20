import type { AuthUserPublic } from "@nexaflow/shared";
import {
  ArrowRightLeft, BadgeCheck, BarChart3, BookOpen, Bot, Building2,
  ClipboardList, Cloud, Coins, CreditCard, FileText, GitBranch, Globe, HeartPulse,
  KeyRound, Languages, LayoutDashboard, LifeBuoy, Mail, Package, ShieldCheck,
  Smartphone, Sparkles, Star, Users, WalletCards, Workflow,
  type LucideIcon,
} from "lucide-react";

type OperatorRole = Exclude<NonNullable<AuthUserPublic["platformRole"]>, "OWNER">;
type PlatformLink = {
  href: string;
  label: string;
  icon: LucideIcon;
  operatorRoles: readonly OperatorRole[];
  activeRoutes?: string[];
};

const everyone: readonly OperatorRole[] = ["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"];
const operations: readonly OperatorRole[] = ["OPERATIONS", "AUDITOR"];
const finance: readonly OperatorRole[] = ["FINANCE", "AUDITOR"];
const support: readonly OperatorRole[] = ["OPERATIONS", "SUPPORT", "AUDITOR"];
const auditors: readonly OperatorRole[] = ["AUDITOR"];

const platformGroups: ReadonlyArray<{ label: string; items: readonly PlatformLink[] }> = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Home", icon: LayoutDashboard, operatorRoles: everyone },
      { href: "/tenants", label: "Customers", icon: Users, operatorRoles: support },
      { href: "/white-label-customers", label: "White-label customers", icon: BadgeCheck, operatorRoles: support },
      { href: "/partner-overview", label: "Partners", icon: Building2, operatorRoles: everyone },
    ],
  },
  {
    label: "Payments",
    items: [
      { href: "/payments", label: "Payment gateways", icon: CreditCard, operatorRoles: finance },
      { href: "/billing", label: "Plans & billing", icon: Package, operatorRoles: finance },
      { href: "/invoices", label: "Invoices", icon: FileText, operatorRoles: finance },
      { href: "/wallets", label: "Wallets & transactions", icon: WalletCards, operatorRoles: finance },
      { href: "/recharge-requests", label: "Recharge requests", icon: WalletCards, operatorRoles: finance },
      { href: "/plan-pricing", label: "Pricing defaults", icon: Coins, operatorRoles: finance },
      { href: "/rates", label: "WhatsApp rates", icon: ClipboardList, operatorRoles: finance },
      { href: "/currency-rates", label: "Currency rates", icon: ArrowRightLeft, operatorRoles: finance },
    ],
  },
  {
    label: "Customer & partner",
    items: [
      { href: "/partner-health", label: "Partner health", icon: BarChart3, operatorRoles: everyone },
      { href: "/partner-applications", label: "Partner applications", icon: ClipboardList, operatorRoles: auditors },
      { href: "/partner-tiers", label: "Partner tiers", icon: Package, operatorRoles: finance },
      { href: "/domains", label: "White-label domains", icon: Globe, operatorRoles: operations },
      { href: "/trials", label: "Trials", icon: BadgeCheck, operatorRoles: support },
      { href: "/partner-commissions", label: "Partner commissions", icon: Coins, operatorRoles: finance },
      { href: "/customer-referrals", label: "Customer referrals", icon: Users, operatorRoles: finance },
      { href: "/managed-services", label: "Managed services", icon: LifeBuoy, operatorRoles: operations },
    ],
  },
  {
    label: "WhatsApp & support",
    items: [
      { href: "/platform-settings", label: "WhatsApp setup", icon: Smartphone, operatorRoles: operations, activeRoutes: ["/whatsapp-api"] },
      { href: "/platform-support", label: "Customer support", icon: LifeBuoy, operatorRoles: support },
      { href: "/display-name-status", label: "Display name status", icon: BadgeCheck, operatorRoles: operations },
      { href: "/number-migrations", label: "Number migrations", icon: ArrowRightLeft, operatorRoles: support },
      { href: "/admin-review-requests", label: "Review requests", icon: Star, operatorRoles: support },
      { href: "/template-starters", label: "Shared WhatsApp starters", icon: FileText, operatorRoles: operations },
      { href: "/chatbot-starters", label: "Shared chatbot starters", icon: Bot, operatorRoles: operations },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/platform-health", label: "Platform health", icon: HeartPulse, operatorRoles: everyone },
      { href: "/platform-monitor", label: "Security monitor", icon: ShieldCheck, operatorRoles: support },
      { href: "/provider-routes", label: "Provider incidents", icon: GitBranch, operatorRoles: operations },
      { href: "/platform-operations", label: "Backup & releases", icon: Workflow, operatorRoles: operations },
      { href: "/audit-logs", label: "Audit logs", icon: ClipboardList, operatorRoles: everyone },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/platform-staff", label: "Platform staff", icon: Users, operatorRoles: everyone },
      { href: "/secret-vault", label: "API keys", icon: KeyRound, operatorRoles: operations },
      { href: "/smtp-config", label: "Email delivery", icon: Mail, operatorRoles: operations },
      { href: "/google-login-config", label: "Google sign-in", icon: Globe, operatorRoles: operations },
      { href: "/storage-config", label: "Media storage", icon: Cloud, operatorRoles: operations },
      { href: "/cms", label: "Website content", icon: FileText, operatorRoles: operations },
      { href: "/languages", label: "Platform languages", icon: Languages, operatorRoles: operations },
      { href: "/products", label: "Product add-ons", icon: Package, operatorRoles: ["OPERATIONS", "FINANCE", "AUDITOR"] },
      { href: "/credit-rules", label: "Credit rules", icon: WalletCards, operatorRoles: ["OPERATIONS", "FINANCE", "AUDITOR"] },
      { href: "/ai-providers", label: "AI providers", icon: Bot, operatorRoles: operations },
      { href: "/ai-routing", label: "AI routing", icon: Workflow, operatorRoles: operations },
      { href: "/ai-prompts", label: "AI prompts", icon: Sparkles, operatorRoles: operations },
      { href: "/ai-template-categories", label: "AI template categories", icon: BookOpen, operatorRoles: operations },
    ],
  },
];

const linksByHref = new Map(platformGroups.flatMap(({ items }) => items.map((item) => [item.href, item])));

// This controls shortcuts only. The API remains responsible for authorization.
export function showPlatformLink(role: AuthUserPublic["platformRole"], href: string): boolean {
  if (!role || role === "OWNER") return true;
  return linksByHref.get(href)?.operatorRoles.includes(role) === true;
}

export function platformNavigationFor(role: AuthUserPublic["platformRole"]) {
  return platformGroups
    .map(({ label, items }) => ({ label, items: items.filter(({ href }) => showPlatformLink(role, href)) }))
    .filter(({ items }) => items.length > 0);
}

export function canEditPlatformOperations(role: AuthUserPublic["platformRole"]): boolean {
  return !role || role === "OWNER" || role === "OPERATIONS";
}
