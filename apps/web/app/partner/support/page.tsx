"use client";

import { Mail, Book, MessageSquare, FileText } from "lucide-react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";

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
    description: "Get help from our support team",
    href: "/dashboard/support",
    action: "Contact platform support",
    hours: "Follow updates and replies in your support ticket",
    icon: Mail,
  },
  {
    title: "Customer tickets",
    description: "Answer the requests your customers send you",
    href: "/partner/tickets",
    action: "Open customer tickets",
    hours: "Each customer conversation stays in one place",
    icon: MessageSquare,
  },
];

export default function SupportPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });

  if (loading || !user) {
    return <PortalLoading />;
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
                  <Icon className="h-5 w-5 mt-0.5 text-emerald-700 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-[var(--nx-text)]">{channel.title}</h3>
                    <p className="mt-1 text-sm text-[var(--nx-muted)]">{channel.description}</p>
                    <div className="mt-3 space-y-1">
                      <a href={channel.href} className="nx-button nx-button-secondary min-h-12">{channel.action}</a>
                      <p className="text-xs text-[var(--nx-muted)]">{channel.hours}</p>
                    </div>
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
