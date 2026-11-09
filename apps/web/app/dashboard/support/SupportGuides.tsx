"use client";

import { useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, Search } from "lucide-react";

const guides = [
  {
    id: "account",
    title: "Account and sign-in",
    summary: "Sign in, recover access, and manage two-step verification.",
    keywords: "login log password forgot reset email verify verification invite invitation otp 2fa authenticator security",
    steps: [
      "Use the email address tied to your workspace or team invitation. Check your inbox for any verification or invitation email.",
      "Use Forgot password on the login page to request a reset link. Once signed in, open Security to manage two-step verification.",
      "If an invitation has expired or your account has been suspended, contact your workspace administrator.",
    ],
    links: [{ label: "Open account security", href: "/security" }, { label: "Reset password", href: "/reset-password" }],
  },
  {
    id: "subscription",
    title: "Subscription and number slots",
    summary: "Find your software plan and request a plan change.",
    keywords: "pricing billing plan price payment invoices upgrade downgrade cancel renew limit capacity slots device subscription",
    steps: [
      "Open Billing to see your current software plan and the plans offered for your workspace. A plan request may need approval before it takes effect.",
      "Open WhatsApp Settings to see your number slots and current usage. Your primary number and enabled additional numbers count toward the configured limit.",
      "If your number uses direct Meta billing, manage its messaging payment method in WhatsApp Manager. The software plan is billed separately.",
    ],
    links: [{ label: "Open workspace billing", href: "/dashboard/billing" }, { label: "View number usage", href: "/whatsapp-settings" }],
  },
  {
    id: "team",
    title: "Agents and roles",
    summary: "Invite staff and understand who can see a conversation.",
    keywords: "agent agents team roles role assign assignment unassigned owner permissions access seats members invite staff supervisor",
    steps: [
      "As a business admin, open Team to invite a team lead or agent. Select the role and, if relevant, assign the person to a team.",
      "Business admins and team leads can review inbox conversations in their workspace. Agents can open conversations assigned to them.",
      "If an agent cannot open a conversation, check their workspace membership and the conversation's assignment.",
    ],
    links: [{ label: "Open team settings", href: "/settings/teams" }, { label: "Open inbox", href: "/inbox" }],
  },
  {
    id: "numbers",
    title: "WhatsApp numbers",
    summary: "Connect your primary number and check an inbox number.",
    keywords: "whatsapp number numbers phone add connect embedded signup primary secondary meta business waba webhook token billing registration health",
    steps: [
      "In WhatsApp Settings, use Connect with Meta when it is available. Choose the business and number you manage and complete any verification and registration steps Meta requests.",
      "Use WhatsApp Numbers to manage inbox labels and additional numbers. Health check shows information Meta reports for that number.",
      "After setup, confirm a controlled send and reply. For direct Meta billing, add or update the payment method in WhatsApp Manager.",
    ],
    links: [{ label: "Open WhatsApp Settings", href: "/whatsapp-settings" }],
  },
  {
    id: "mobile",
    title: "Android and iOS",
    summary: "Open your inbox on a phone and check native app availability.",
    keywords: "mobile android ios iphone ipad apk app install download native device store push notifications browser",
    steps: [
      "Open the inbox in your phone's browser and sign in with the same workspace account.",
      "For a native Android or iOS installation, ask support about a signed build available to your workspace.",
      "Push notifications depend on the installed build, device permission, and the workspace's notification setup.",
    ],
    links: [{ label: "Open the mobile-friendly inbox", href: "/inbox" }],
  },
  {
    id: "api",
    title: "API and webhooks",
    summary: "Find the exact API reference, OpenAPI file, and webhook quickstart.",
    keywords: "developer api docs openapi rest endpoint endpoints key keys token webhook webhooks zapier make n8n integrations sdk curl auth",
    steps: [
      "Use the API reference for routes and payloads. The workspace API is under /api/public/v1.",
      "In Developer, create a scoped workspace key and download the OpenAPI JSON. Verify the key against GET /api/public/v1/status.",
      "Use the public quickstart for the named flow webhook request and its event ID rules. Keep API keys and signing secrets in your integration's secure settings.",
    ],
    links: [
      { label: "Open API reference", href: "/api-docs" },
      { label: "Open Developer and OpenAPI JSON", href: "/developer" },
      { label: "Open API and webhook quickstart", href: "/docs#api" },
    ],
  },
];

const stopWords = new Set(["about", "and", "are", "can", "could", "for", "how", "into", "need", "the", "want", "what", "where", "with", "would", "you", "your"]);

function terms(value: string) {
  return new Set((value.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => word.length > 1 && !stopWords.has(word)));
}

function searchGuides(query: string) {
  const queryTerms = terms(query);
  if (!queryTerms.size) return guides;

  return guides
    .map((guide) => {
      const titleTerms = terms(guide.title);
      const guideTerms = terms(`${guide.summary} ${guide.keywords}`);
      const score = Array.from(queryTerms).reduce(
        (total, term) => total + (titleTerms.has(term) ? 2 : guideTerms.has(term) ? 1 : 0),
        0,
      );
      return { guide, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ guide }) => guide);
}

export function SupportGuides({ onContact, contactDisabled }: { onContact: (question: string) => void; contactDisabled: boolean }) {
  const [query, setQuery] = useState("");
  const question = query.trim();
  const results = searchGuides(question);

  return (
    <section aria-labelledby="support-guides-heading" className="mb-6 rounded-xl border border-[#dce8d3] bg-[#f5f8ef] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#e7efd9] text-[#34571b]">
          <BookOpen aria-hidden="true" className="h-5 w-5" />
        </span>
        <div>
          <h2 id="support-guides-heading" className="text-base font-semibold text-[#17271b]">Ask Nexa Flow</h2>
          <p className="mt-1 text-sm text-[#475940]">Search product guides or browse a topic below.</p>
        </div>
      </div>
      <label className="mt-4 flex max-w-lg items-center gap-2 rounded-lg border border-[#80937b] bg-white px-3">
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[#526053]" />
        <span className="sr-only">Search product guides</span>
        <input
          type="search"
          value={query}
          maxLength={240}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="How do I add a WhatsApp number?"
          className="min-h-11 w-full min-w-0 bg-transparent text-sm text-slate-900"
        />
      </label>
      {question && (
        <p role="status" className="mt-3 text-xs text-[#475940]">
          {results.length ? `${results.length} matching ${results.length === 1 ? "guide" : "guides"}` : "No guides matched your search."}
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {results.map((guide) => (
          <details key={guide.id} className="group self-start rounded-lg border border-[#dce8d3] bg-white">
            <summary className="flex cursor-pointer list-none items-start justify-between gap-3 rounded-lg px-4 py-3">
              <span>
                <span className="block text-sm font-semibold text-slate-900">{guide.title}</span>
                <span className="mt-1 block text-xs leading-5 text-slate-600">{guide.summary}</span>
              </span>
              <ChevronDown aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#34571b] group-open:rotate-180" />
            </summary>
            <div className="border-t border-[#dce8d3] px-4 py-3">
              <ol className="list-decimal space-y-2 ps-4 text-sm leading-6 text-slate-700">
                {guide.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                {guide.links.map((link) => (
                  <a key={link.href} href={link.href} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34571b] underline-offset-4 hover:underline">
                    {link.label} <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>
            </div>
          </details>
        ))}
      </div>
      {question && (
        <button type="button" onClick={() => onContact(question)} disabled={contactDisabled}
          className="mt-4 inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-[#34571b] underline underline-offset-4 disabled:opacity-50">
          Use this question in a support ticket
        </button>
      )}
    </section>
  );
}
