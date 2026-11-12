"use client";

import Link from "next/link";
import type { ComponentType } from "react";
import { GoogleAuthIcon } from "../../(auth)/GoogleAuthIcon";
import {
  Bot,
  CreditCard,
  ExternalLink,
  Globe,
  ShieldCheck,
  KeyRound,
  BellRing,
  WalletCards,
} from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import {
  customerSettingsNav,
  SettingsConsoleFrame,
  SettingsStatusPill,
} from "../../../src/components/SettingsConsoleFrame";
import { useAuth } from "../../../src/hooks/useAuth";

export default function DashboardSettingsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  const navItems = customerSettingsNav(user.role);
  const isOwner = user.role === "BUSINESS_ADMIN";

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      <SettingsConsoleFrame
        activeKey="general"
        navItems={navItems}
        eyebrow="Account settings"
        title="Settings"
        description={isOwner
          ? "Manage billing, WhatsApp, integrations, AI agents and account security."
          : "Manage AI agents, personal notifications and account security."}
        workspaceLabel="Customer portal"
      >
        <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                Account profile
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Review your profile, active role, and account access.
              </p>
            </div>
            <SettingsStatusPill enabled label={user.role} />
          </div>
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <InfoCard label="User" value={user.name} hint={user.email} />
            <InfoCard
              label="Role"
              value={user.role.replace(/_/g, " ")}
              hint="Access is controlled by RBAC."
            />
            <InfoCard
              label="Tenant"
              value={user.tenantId ?? "Platform"}
              hint="All business data stays tenant-scoped."
            />
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-2">
          {isOwner && <>
          <SettingsLinkCard
            icon={CreditCard}
            title="Plan & billing"
            description="Review the active plan, request plan changes, and compare account limits."
            href="/dashboard/billing"
            status="Open"
          />
          <SettingsLinkCard
            icon={WalletCards}
            title="Wallet & payments"
            description="Recharge wallet credits, configure auto-recharge, and inspect ledger activity."
            href="/dashboard/wallet"
            status="Open"
          />
          <SettingsLinkCard
            icon={Globe}
            title="WhatsApp connection"
            description="Connect your WhatsApp number, check its status, and open Meta payment settings."
            href="/whatsapp-settings"
            status="Open"
          />
          <SettingsLinkCard
            icon={Globe}
            title="Integrations"
            description="Manage connected services, webhooks, and API keys."
            href="/dashboard/integrations"
            status="Open"
          />
          </>}
          <SettingsLinkCard
            icon={Bot}
            title="AI agents"
            description="Manage AI agents, knowledge base, AI Studio access, and automation behavior."
            href="/ai-agents"
            status={features?.aiAgents === false ? "Disabled" : "Enabled"}
          />
          <SettingsLinkCard
            icon={BellRing}
            title="WhatsApp notifications"
            description="Opt into paid login, customer-reply, and PDF report alerts."
            href="/settings/whatsapp-notifications"
            status="Configurable"
          />
          <SettingsLinkCard
            icon={ShieldCheck}
            title="Security"
            description="Set up an authenticator app or email codes, and review recent sign-ins."
            href="/security"
            status="Open"
          />
          <SettingsLinkCard
            icon={GoogleAuthIcon}
            title="Google sign-in"
            description="Connect or manage the Google account you use to sign in."
            href="/security#connected-accounts"
            status="Open"
          />
          {isOwner && (
            <SettingsLinkCard
              icon={KeyRound}
              title="Customer-approved support access"
              description="Generate a short-lived PIN before an authorised operator can access your account."
              href="/settings/support-access"
              status="Customer controlled"
            />
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-950">
            Module access
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Feature flags and product access are enforced server-side. This view
            mirrors what the current tenant can see.
          </p>
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {Object.entries({
              "AI Studio": features?.aiStudio,
              Campaigns: features?.campaigns,
              Flows: features?.flows,
              Webhooks: features?.webhooks,
              Appointments: features?.appointments,
              Inbox: products?.inbox,
            }).map(([label, value]) => (
              <div
                key={label}
                className="flex items-center justify-between rounded-lg border border-slate-200 p-3"
              >
                <span className="text-sm font-semibold text-slate-700">
                  {label}
                </span>
                <SettingsStatusPill enabled={value !== false} />
              </div>
            ))}
          </div>
        </section>
      </SettingsConsoleFrame>
    </DashboardShell>
  );
}

function InfoCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <p className="text-xs font-black uppercase tracking-[0.24em] text-slate-400">
        {label}
      </p>
      <p className="mt-3 truncate text-sm font-semibold text-slate-950">
        {value}
      </p>
      <p className="mt-2 text-xs leading-5 text-slate-500">{hint}</p>
    </div>
  );
}

function SettingsLinkCard({
  icon: Icon,
  title,
  description,
  href,
  status,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  href: string;
  status: string;
}) {
  const enabled = status !== "Disabled";
  return (
    <Link
      href={href}
      className="group rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-4">
        <span className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
          <Icon className="h-5 w-5" />
        </span>
        <SettingsStatusPill enabled={enabled} label={status} />
      </div>
      <h3 className="mt-4 text-base font-semibold text-slate-950">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-500">{description}</p>
      <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700">
        Open settings
        <ExternalLink className="h-4 w-4" />
      </span>
    </Link>
  );
}
