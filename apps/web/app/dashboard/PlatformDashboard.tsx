import Link from "next/link";
import type { AuthUserPublic } from "@nexaflow/shared";
import {
  ArrowUpRight, Building2, CreditCard, HeartPulse, LifeBuoy, MessageSquare,
  MessagesSquare, RefreshCw, Smartphone, Users, Workflow,
} from "lucide-react";
import { showPlatformLink } from "../../src/lib/platformNavigation";

interface PlatformTotals {
  tenants?: number;
  activeTenants?: number;
  messagesToday?: number;
  messagesMonth?: number;
  activeConversations?: number;
  conversations?: number;
  mrrInPaisa?: number;
}

const operations = [
  { label: "Customers", detail: "Business accounts and workspace access", href: "/tenants", icon: Building2 },
  { label: "Partners", detail: "Partner accounts, portfolios and tiers", href: "/partner-overview", icon: Users },
  { label: "Customer support", detail: "Support requests and replies across accounts", href: "/platform-support", icon: LifeBuoy },
  { label: "Platform health", detail: "Service availability and job queues", href: "/platform-health", icon: HeartPulse },
  { label: "Partner health", detail: "Partner domains, email and billing status", href: "/partner-health", icon: HeartPulse },
] as const;

const configuration = [
  { label: "Plans & billing", detail: "Software plans and subscriptions", href: "/billing", icon: CreditCard },
  { label: "Payment gateways", detail: "Checkout settings and payment activity", href: "/payments", icon: CreditCard },
  { label: "WhatsApp setup", detail: "Meta onboarding and webhook configuration", href: "/platform-settings", icon: Smartphone },
  { label: "Backup & releases", detail: "Backup status and release history", href: "/platform-operations", icon: Workflow },
] as const;

type Access = AuthUserPublic["platformRole"];
type Action = (typeof operations)[number] | (typeof configuration)[number];

const count = new Intl.NumberFormat("en-IN");
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });

function quantity(value?: number) {
  return typeof value === "number" ? count.format(value) : "—";
}

export function PlatformDashboard({ totals, platformRole, failed, retry }: {
  totals: PlatformTotals | null;
  platformRole: Access;
  failed: boolean;
  retry: () => void;
}) {
  const visibleOperations = operations.filter(({ href }) => showPlatformLink(platformRole, href));
  const visibleConfiguration = configuration.filter(({ href }) => showPlatformLink(platformRole, href));
  const loading = !totals && !failed;
  const metrics = [
    { label: "Workspaces", value: quantity(totals?.tenants), detail: totals?.activeTenants === undefined ? null : `${quantity(totals.activeTenants)} active`, icon: Building2 },
    { label: "Messages today", value: quantity(totals?.messagesToday), detail: totals?.messagesMonth === undefined ? null : `${quantity(totals.messagesMonth)} this month`, icon: MessageSquare },
    { label: "Active conversations", value: quantity(totals?.activeConversations), detail: totals?.conversations === undefined ? null : `${quantity(totals.conversations)} total`, icon: MessagesSquare },
    ...(showPlatformLink(platformRole, "/billing") ? [{ label: "Monthly plan value", value: typeof totals?.mrrInPaisa === "number" ? rupees.format(totals.mrrInPaisa / 100) : "—", detail: "Based on active subscription plans", icon: CreditCard }] : []),
  ];

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <header className="nx-surface border-s-4 border-s-[var(--ag-green-strong)] p-5 sm:p-7">
        <p className="mb-2 text-sm font-semibold text-[var(--nx-muted)]">Super Admin</p>
        <h1 className="nx-display text-3xl text-[var(--nx-text)] sm:text-4xl">Platform overview</h1>
      </header>

      <section aria-labelledby="platform-activity-title" aria-busy={loading}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="platform-activity-title" className="text-lg font-semibold text-[var(--nx-text)]">Platform activity</h2>
          {totals && <button type="button" onClick={retry} className="nx-workspace-button min-h-11">
            <RefreshCw aria-hidden="true" className="size-4" /> Refresh activity
          </button>}
        </div>
        {failed ? (
          <div className="nx-surface flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p role="status" className="text-[var(--nx-text)]">Platform activity could not be loaded.</p>
            <button type="button" onClick={retry} className="nx-workspace-button min-h-11">Retry platform activity</button>
          </div>
        ) : loading ? (
          <p role="status" className="nx-surface p-4 text-sm text-[var(--nx-muted)]">Loading platform activity…</p>
        ) : (
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
            {metrics.map(({ label, value, detail, icon: Icon }) => (
              <div key={label} className="nx-surface min-w-0 p-4 sm:p-5">
                <dt className="text-sm font-medium text-[var(--nx-muted)]">
                  <span aria-hidden="true" className="mb-3 grid size-9 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
                    <Icon className="size-4" />
                  </span>
                  {label}
                </dt>
                <dd className="nx-display mt-1 text-2xl tabular-nums text-[var(--nx-text)] [overflow-wrap:anywhere] sm:text-3xl">{value}</dd>
                {detail && <dd className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">{detail}</dd>}
              </div>
            ))}
          </dl>
        )}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {visibleOperations.length > 0 && <ActionGroup title="Operations" id="platform-operations-title" actions={visibleOperations} />}
        {visibleConfiguration.length > 0 && <ActionGroup title="Configuration" id="platform-configuration-title" actions={visibleConfiguration} />}
      </div>
    </div>
  );
}

function ActionGroup({ title, id, actions }: { title: string; id: string; actions: Action[] }) {
  return (
    <section aria-labelledby={id} className="nx-surface min-w-0 overflow-hidden">
      <h2 id={id} className="px-4 pb-2 pt-4 text-lg font-semibold text-[var(--nx-text)] sm:px-5">{title}</h2>
      <ul className="divide-y divide-[var(--nx-border)]">
        {actions.map(({ label, detail, href, icon: Icon }) => (
          <li key={href}>
            <Link href={href} prefetch={false}
              className="flex min-h-16 items-center gap-3 px-4 py-2.5 text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] sm:px-5">
              <Icon aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{label}</span>
                <span className="mt-0.5 block text-sm leading-5 text-[var(--nx-muted)]">{detail}</span>
              </span>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted)]" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
