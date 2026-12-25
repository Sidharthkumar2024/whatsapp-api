"use client";

import * as Popover from "@radix-ui/react-popover";
import { ArrowRight, BookOpen, HelpCircle, X } from "lucide-react";
import Link from "next/link";
import { platformAppHref } from "../lib/platformOrigins";
import { HEADER_ICON_ACTION } from "./HeaderAccountActions";

const topics = [
  { paths: ["/inbox", "/dashboard/inbox"], title: "Inbox", guide: "first-conversation", text: "Open a conversation to reply or review its assignment. When the WhatsApp reply window closes, choose an approved template to reach the contact." },
  { paths: ["/whatsapp-numbers", "/whatsapp-settings", "/onboarding"], title: "WhatsApp setup", guide: "numbers", text: "Connect or manage a number you own. For numbers using direct Meta billing, the account owner adds the payment method in WhatsApp Manager." },
  { paths: ["/dashboard/campaigns", "/campaigns", "/broadcast"], title: "Campaigns", guide: "campaigns", text: "Choose your audience, select an approved template, and check the recipients and schedule on the Review step." },
  { paths: ["/dashboard/templates", "/templates"], title: "Templates", guide: "templates", text: "Start from the library or create a draft. Preview the content and fill in examples before sending the template to Meta for approval." },
  { paths: ["/chatbot", "/flows"], title: "Chatbot", guide: "chatbot-builder", text: "Connect a trigger to your actions on the canvas. Use Test to try the current draft before saving or publishing it." },
  { paths: ["/whatsapp-forms", "/forms"], title: "Forms", guide: "whatsapp-forms", text: "Add and reorder fields, then check the preview before publishing. You can review submitted responses from the form editor." },
  { paths: ["/reports", "/dashboard/analytics"], title: "Reports", guide: "reports", text: "Choose the date range and, where available, a WhatsApp number before reviewing totals or downloading a report." },
  { paths: ["/settings/teams", "/settings/roles"], title: "Agents & roles", guide: "team", text: "Manage your team members, their roles, and the WhatsApp numbers they can access." },
  { paths: ["/dashboard/settings", "/settings", "/security"], title: "Account settings", guide: "account", text: "Open Security to manage two-factor authentication, connected sign-in methods and recent sign-ins." },
  { paths: ["/dashboard/billing"], title: "Plan and billing", guide: "subscription", text: "Review your plan, included number slots and payment history. Messaging billed directly by Meta is separate from your software plan." },
  { paths: ["/dashboard/support"], title: "Support", guide: "support-ticket", text: "Search the guides first. If you still need help, open a new ticket and follow the reply on this page." },
  { paths: ["/contacts"], title: "Contacts", guide: "contacts-and-audience", text: "Add one contact or import a CSV file. Record how each person agreed to receive messages." },
  { paths: ["/contact-groups"], title: "Contact groups", guide: "contact-groups", text: "Put customers in groups, then choose a group when you create a campaign." },
  { paths: ["/appointments"], title: "Appointments", guide: "bookings", text: "Set your hours, share a booking link and manage each visit from the calendar." },
  { paths: ["/auto-reminders"], title: "Auto reminders", guide: "auto-reminders", text: "Start from a recipe, choose the date and an approved template, then turn the reminder on." },
  { paths: ["/drip-sequences", "/dashboard/workflow-builder"], title: "Drip sequences", guide: "drip-sequences", text: "Plan a series of messages and choose who enters it." },
  { paths: ["/lead-sources"], title: "Lead sources", guide: "lead-sources", text: "Bring enquiries from portals and forms into your contacts." },
  { paths: ["/ai-receptionist"], title: "AI receptionist", guide: "ai-receptionist", text: "Choose what the receptionist does. Add your services and answers before turning it on." },
  { paths: ["/integrations"], title: "Integrations", guide: "integrations", text: "Press Connect, sign in to the tool and allow access." },
  { paths: ["/instagram"], title: "Comment to DM", guide: "comment-to-dm", text: "Choose a post and a word. People who comment it get a private reply." },
] as const;

export function HeaderPageHelp({ pathname, canOpenSupport }: { pathname: string; canOpenSupport: boolean }) {
  const topic = topics.find(({ paths }) => paths.some((path) => pathname === path || pathname.startsWith(`${path}/`))) ?? {
    title: pathname === "/dashboard" ? "Home" : "Find a page",
    text: pathname === "/dashboard"
      ? "Review activity and recent campaigns. Account owners can select a number, check its Meta health, and open that number’s Inbox."
      : "Use Search pages in the header or open the navigation menu to find tools available to your role.",
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label="Help for this page" title="Help for this page" className={HEADER_ICON_ACTION}>
          <HelpCircle aria-hidden="true" className="h-4 w-4" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-portal-appearance-overlay aria-label="Help for this page" align="end" sideOffset={8} collisionPadding={12} className="z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--nx-text)]">{topic.title}</h2>
            <Popover.Close aria-label="Close help" className="grid size-9 shrink-0 place-items-center rounded-md text-[var(--nx-muted)] hover:bg-[var(--nx-live-soft)] focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
              <X aria-hidden="true" className="h-4 w-4" />
            </Popover.Close>
          </div>
          <p className="text-sm leading-5 text-[var(--nx-muted)]">{topic.text}</p>
          {"guide" in topic && (
            <Popover.Close asChild>
              <Link href={platformAppHref(`/learn/guide/${topic.guide}`)} className="nx-workspace-button mt-3 min-h-10 w-full justify-between">
                Read the {topic.title} guide <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </Popover.Close>
          )}
          <Popover.Close asChild>
            <Link href={platformAppHref("/learn")} className="nx-workspace-button mt-3 min-h-10 w-full justify-between">
              <span className="inline-flex items-center gap-2"><BookOpen aria-hidden="true" className="size-4" /> Open Learn Hub</span>
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </Popover.Close>
          {canOpenSupport && (
            <Popover.Close asChild>
              <Link href={platformAppHref("/dashboard/support#support-guides-heading")} className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-[var(--ag-green-strong)] underline underline-offset-2">
                Support guides and Ask Nexadly
              </Link>
            </Popover.Close>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
