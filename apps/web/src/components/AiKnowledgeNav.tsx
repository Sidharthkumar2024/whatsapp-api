import Link from "next/link";
import { BarChart3, BookOpen, Bot, KeyRound } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";

const sections = [
  { href: "/ai-providers", label: "AI providers", icon: KeyRound, permission: Permissions.AI_PROVIDER_MANAGE },
  { href: "/knowledge-base", label: "Knowledge bases", icon: BookOpen, permission: Permissions.KNOWLEDGE_BASE_MANAGE },
  { href: "/ai-agents", label: "Bots & playground", icon: Bot, permission: Permissions.AI_AGENT_MANAGE },
  { href: "/ai-usage", label: "Usage & limits", icon: BarChart3, permission: Permissions.TEAM_MANAGE },
] as const;

export function AiKnowledgeNav({ current, role, permissions, knowledge, agents }: {
  current: typeof sections[number]["href"];
  role: keyof typeof RolePermissions;
  permissions?: readonly string[];
  knowledge?: boolean;
  agents?: boolean;
}) {
  const open = sections.filter(({ href, permission }) =>
    RolePermissions[role].includes(permission) && (!permissions || permissions.includes(permission)) &&
    (href !== "/knowledge-base" || knowledge !== false) && (href !== "/ai-agents" || agents !== false));
  if (!open.length) return null;
  return <nav aria-label="AI & Knowledge" className="mb-5 flex flex-wrap gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-1.5">
    {open.map(({ href, label, icon: Icon }) =>
      <Link key={href} href={href} aria-current={current === href ? "page" : undefined}
        className={`nx-workspace-button min-h-10 rounded-xl px-3 ${current === href ? "nx-workspace-button-primary" : ""}`}>
        <Icon size={16} aria-hidden="true" />{label}
      </Link>,
    )}
  </nav>;
}
