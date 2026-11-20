"use client";

import { Mail, Book, MessageSquare, FileText } from "lucide-react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { PLATFORM_SUPPORT_EMAIL } from "../../../src/lib/brand";

const RESOURCES = [
  {
    title: "Getting started",
    description: "Step-by-step guides for onboarding and customer operations",
    icon: Book,
    link: "/learn",
    color: "bg-[var(--nx-surface)] text-[var(--nx-text)] border-[var(--nx-border)]",
  },
  {
    title: "Partner Portal Guide",
    description: "Learn how to use the Partner Portal effectively",
    icon: FileText,
    link: "/partner/customers",
    color: "bg-[var(--nx-surface)] text-[var(--nx-text)] border-[var(--nx-border)]",
  },
  {
    title: "FAQ & Troubleshooting",
    description: "Common questions and solutions",
    icon: MessageSquare,
    link: "/learn/search",
    color: "bg-[var(--nx-surface)] text-[var(--nx-text)] border-[var(--nx-border)]",
  },
  {
    title: "White-label setup",
    description: "Manage your customer-facing brand, domain and email identity",
    icon: FileText,
    link: "/partner/whitelabel",
    color: "bg-[var(--nx-surface-raised)] text-[var(--nx-text)] border-[var(--nx-border)]",
  },
];

const SUPPORT_CHANNELS = [
  {
    title: "Platform Support",
    description: "Email our team for help with your partner account or the platform",
    actionLabel: PLATFORM_SUPPORT_EMAIL,
    actionHref: `mailto:${PLATFORM_SUPPORT_EMAIL}`,
    icon: Mail,
  },
  {
    title: "Support Tickets",
    description: "Create a ticket and follow replies in the portal",
    actionLabel: "Open support tickets",
    actionHref: "/partner/tickets",
    icon: MessageSquare,
  },
];

export default function SupportPage() {
  const { user, loading, signOut } = useAuth({ required: true });

  if (loading || !user) {
    return <div className="p-8 text-sm text-[var(--nx-muted)]">Loading...</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Help & Support</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          Resources, documentation, and support channels to help you succeed.
        </p>
      </div>

      {/* Learning Resources */}
      <div className="mb-8">
        <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Learning Resources</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {RESOURCES.map((resource) => {
            const Icon = resource.icon;
            return (
              <a
                key={resource.title}
                href={resource.link}
                target={resource.link.startsWith("http") ? "_blank" : undefined}
                rel={resource.link.startsWith("http") ? "noopener noreferrer" : undefined}
                className={`rounded-2xl border p-5 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 hover:shadow-md ${resource.color}`}
              >
                <div className="flex items-start gap-3">
                  <Icon className="h-5 w-5 mt-0.5 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">{resource.title}</h3>
                    <p className="mt-1 text-sm opacity-90">{resource.description}</p>
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      </div>

      {/* Support Channels */}
      <div className="mb-8">
        <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Support Channels</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {SUPPORT_CHANNELS.map((channel) => {
            const Icon = channel.icon;
            return (
              <div key={channel.title} className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                <div className="flex items-start gap-3">
                  <Icon className="h-5 w-5 mt-0.5 text-indigo-600 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-[var(--nx-text)]">{channel.title}</h3>
                    <p className="mt-1 text-sm text-[var(--nx-muted)]">{channel.description}</p>
                    <a
                      href={channel.actionHref}
                      className="nx-button nx-button-secondary mt-3 min-h-12 max-w-full [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                    >
                      {channel.actionLabel}
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Links */}
      <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-6">
        <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Quick Links</h2>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          <a
            href="/partner/customers"
            className="nx-button nx-button-secondary min-h-12 justify-start"
          >
            Manage Customers
          </a>
          <a
            href="/partner/team-members"
            className="nx-button nx-button-secondary min-h-12 justify-start"
          >
            Team Settings
          </a>
          <a
            href="/partner/audit"
            className="nx-button nx-button-secondary min-h-12 justify-start"
          >
            Audit Log
          </a>
          <a
            href="/partner/account"
            className="nx-button nx-button-secondary min-h-12 justify-start"
          >
            Account Settings
          </a>
          <a
            href="/partner/invoices"
            className="nx-button nx-button-secondary min-h-12 justify-start"
          >
            View Invoices
          </a>
          <a
            href="/partner/tickets"
            className="nx-button nx-button-secondary min-h-12 justify-start"
          >
            Support Tickets
          </a>
        </div>
      </div>

      {/* Support feedback stays tied to actual conversations. */}
      <div className="mt-8 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
        <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Need help with a customer?</h2>
        <div className="flex items-center gap-3">
          <div>
            <p className="font-medium text-[var(--nx-text)]">Keep the details together</p>
            <p className="text-sm text-[var(--nx-muted)]">
              Include the customer account, affected action and what happened so the support team can investigate.
            </p>
          </div>
        </div>
      </div>
    </PartnerShell>
  );
}
