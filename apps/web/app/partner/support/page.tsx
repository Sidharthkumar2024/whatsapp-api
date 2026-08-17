"use client";

import { Mail, Book, MessageSquare, FileText } from "lucide-react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";

const RESOURCES = [
  {
    title: "API Documentation",
    description: "Complete REST API reference and integration guides",
    icon: Book,
    link: "/docs/api",
    color: "bg-blue-50 text-blue-700 border-blue-200",
  },
  {
    title: "Partner Portal Guide",
    description: "Learn how to use the Partner Portal effectively",
    icon: FileText,
    link: "/docs/partner-portal",
    color: "bg-green-50 text-green-700 border-green-200",
  },
  {
    title: "FAQ & Troubleshooting",
    description: "Common questions and solutions",
    icon: MessageSquare,
    link: "/docs/faq",
    color: "bg-purple-50 text-purple-700 border-purple-200",
  },
  {
    title: "Developer Portal",
    description: "API keys, request history, and integration examples",
    icon: FileText,
    link: "/developer",
    color: "bg-slate-50 text-slate-700 border-slate-200",
  },
];

const SUPPORT_CHANNELS = [
  {
    title: "Platform Support",
    description: "Get help from our support team",
    contact: "Create a support ticket for the platform team",
    hours: "Available Monday-Friday, 9AM-6PM EST",
    icon: Mail,
  },
  {
    title: "Support Tickets",
    description: "Track your support requests in the portal",
    contact: "Create a ticket in Support Tickets section",
    hours: "Response within 24 hours",
    icon: MessageSquare,
  },
];

export default function SupportPage() {
  const { user, loading, signOut } = useAuth({ required: true });

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-slate-950">Help & Support</h1>
        <p className="mt-1 text-sm text-slate-500">
          Resources, documentation, and support channels to help you succeed.
        </p>
      </div>

      {/* Learning Resources */}
      <div className="mb-8">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">Learning Resources</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {RESOURCES.map((resource) => {
            const Icon = resource.icon;
            return (
              <a
                key={resource.title}
                href={resource.link}
                target={resource.link.startsWith("http") ? "_blank" : undefined}
                rel={resource.link.startsWith("http") ? "noopener noreferrer" : undefined}
                className={`rounded-md border p-4 transition-all hover:shadow-md ${resource.color}`}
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
        <h2 className="mb-4 text-lg font-semibold text-slate-900">Support Channels</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {SUPPORT_CHANNELS.map((channel) => {
            const Icon = channel.icon;
            return (
              <div key={channel.title} className="rounded-md border border-slate-200 bg-white p-4">
                <div className="flex items-start gap-3">
                  <Icon className="h-5 w-5 mt-0.5 text-indigo-600 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-slate-900">{channel.title}</h3>
                    <p className="mt-1 text-sm text-slate-600">{channel.description}</p>
                    <div className="mt-3 space-y-1">
                      <p className="font-mono text-sm text-indigo-600">{channel.contact}</p>
                      <p className="text-xs text-slate-500">{channel.hours}</p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Links */}
      <div className="rounded-md border border-slate-200 bg-gradient-to-r from-indigo-50 to-blue-50 p-6">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">Quick Links</h2>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          <a
            href="/partner/api-keys"
            className="rounded border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Manage API Keys
          </a>
          <a
            href="/partner/team-members"
            className="rounded border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Team Settings
          </a>
          <a
            href="/partner/audit"
            className="rounded border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Audit Log
          </a>
          <a
            href="/partner/account"
            className="rounded border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Account Settings
          </a>
          <a
            href="/partner/invoices"
            className="rounded border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            View Invoices
          </a>
          <a
            href="/partner/tickets"
            className="rounded border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
          >
            Support Tickets
          </a>
        </div>
      </div>

      {/* Status & Uptime */}
      <div className="mt-8 rounded-md border border-slate-200 bg-white p-6">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">System Status</h2>
        <div className="flex items-center gap-3">
          <div className="h-3 w-3 rounded-full bg-green-500"></div>
          <div>
            <p className="font-medium text-slate-900">All systems operational</p>
            <p className="text-sm text-slate-500">
              Platform uptime: 99.99% • Last updated: 2 hours ago
            </p>
          </div>
        </div>
      </div>
    </PartnerShell>
  );
}
