"use client";

import Link from "next/link";
import { useCustomerToolPresentation } from "../hooks/useCustomerToolPresentation";
import { customerToolRouteVisible } from "../lib/customerToolPresentation";
import { Mail, Megaphone, MessageSquare, Share2, Youtube } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import type { AutomationNavigationAccess } from "./AutomationChannelsNav";

export function MarketingChannelsNav({ current, role, permissions, features, products }: AutomationNavigationAccess & {
  current: "/sms" | "/email-marketing" | "/social" | "/youtube";
}) {
  const presentation = useCustomerToolPresentation().policy;
  const can = (permission: Permission) => RolePermissions[role].includes(permission) && (!permissions || permissions.includes(permission));
  const links = [
    { href: "/dashboard/campaigns", label: "WhatsApp campaigns", icon: Megaphone, visible: can(Permissions.CAMPAIGN_SEND) && features?.channelWhatsApp !== false && features?.campaigns !== false && products?.campaigns !== false },
    { href: "/sms", label: "SMS marketing", icon: MessageSquare, visible: can(Permissions.TEAM_MANAGE) },
    { href: "/email-marketing", label: "Email marketing", icon: Mail, visible: can(Permissions.TEAM_MANAGE) },
    { href: "/social", label: "Social publishing", icon: Share2, visible: can(Permissions.SOCIAL_MANAGE) && products?.social_scheduling !== false },
    { href: "/youtube", label: "YouTube", icon: Youtube, visible: can(Permissions.SOCIAL_MANAGE) && products?.social_scheduling !== false },
  ];
  return <nav aria-label="Marketing workspaces" className="mb-5 flex flex-wrap gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1">
    {links.filter(link => link.visible && customerToolRouteVisible(link.href, presentation)).map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={`nx-workspace-button min-h-11 gap-2 rounded-lg px-3 text-sm ${current === href ? "nx-workspace-button-primary" : ""}`}><Icon size={16} aria-hidden="true" />{label}</Link>)}
  </nav>;
}
