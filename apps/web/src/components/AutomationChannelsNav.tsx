import Link from "next/link";
import { Bot, GitBranch, Instagram, MessageSquare } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { channelEnabled } from "../lib/channelAvailability";
import { isMetaPublicRouteVisible } from "../lib/metaPublicAvailability";

export interface AutomationNavigationAccess {
  role: keyof typeof RolePermissions;
  permissions?: readonly string[];
  features?: Record<string, boolean> | null;
  products?: Record<string, boolean> | null;
}
export function AutomationChannelsNav({ current, role, permissions, features, products }: AutomationNavigationAccess & {
  current: "/chatbot" | "/instagram/chatbots" | "/instagram" | "/ai-agents";
}) {
  const can = (permission: Permission) => RolePermissions[role].includes(permission) && (!permissions || permissions.includes(permission));
  const visual = can(Permissions.FLOW_PUBLISH) && features?.flows !== false && products?.chatbot_builder !== false;
  const ai = can(Permissions.AI_AGENT_MANAGE) && features?.aiAgents !== false && products?.ai_agents !== false;
  const links = [
    { href: "/chatbot", label: "Visual chatbots", icon: GitBranch, visible: visual },
    { href: "/instagram/chatbots", label: "Instagram chatbot", icon: Instagram, visible: channelEnabled(features, "INSTAGRAM") && (visual || ai) },
    { href: "/ai-agents", label: "AI agents", icon: Bot, visible: ai },
    { href: "/instagram", label: "Comment to DM", icon: MessageSquare, visible: can(Permissions.TEAM_MANAGE) && (channelEnabled(features, "INSTAGRAM") || channelEnabled(features, "FACEBOOK")) },
  ];
  return <nav aria-label="Chatbot workspaces" className="mb-5 flex flex-wrap gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1">
    {links.filter(link => link.visible && isMetaPublicRouteVisible(link.href)).map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={current === href ? "page" : undefined} className={`nx-workspace-button min-h-11 gap-2 rounded-lg px-3 text-sm ${current === href ? "nx-workspace-button-primary" : ""}`}><Icon size={16} aria-hidden="true" />{label}</Link>)}
  </nav>;
}
