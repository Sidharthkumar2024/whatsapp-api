"use client";

import * as Popover from "@radix-ui/react-popover";
import { ArrowRight, BookOpen, HelpCircle, X } from "lucide-react";
import Link from "next/link";
import { platformAppHref } from "../lib/platformOrigins";
import { HEADER_ICON_ACTION } from "./HeaderAccountActions";

const topics = [
  { paths: ["/inbox", "/dashboard/inbox"], title: "Inbox", text: "Open a conversation to reply or review its assignment. When the WhatsApp reply window closes, choose an approved template to reach the contact." },
  { paths: ["/whatsapp-settings", "/onboarding"], title: "WhatsApp setup", text: "Connect or manage a number you own. For numbers using direct Meta billing, the account owner adds the payment method in WhatsApp Manager." },
  { paths: ["/dashboard/campaigns", "/campaigns", "/broadcast"], title: "Campaigns", text: "Choose your audience, select an approved template, and check the recipients and schedule on the Review step." },
  { paths: ["/dashboard/templates", "/templates"], title: "Templates", text: "Start from the library or create a draft. Preview the content and fill in examples before sending the template to Meta for approval." },
  { paths: ["/chatbot", "/flows"], title: "Chatbot", text: "Connect a trigger to your actions on the canvas. Use Test to try the current draft before saving or publishing it." },
  { paths: ["/whatsapp-forms", "/forms"], title: "Forms", text: "Add and reorder fields, then check the preview before publishing. You can review submitted responses from the form editor." },
  { paths: ["/reports", "/dashboard/analytics"], title: "Reports", text: "Choose the date range and, where available, a WhatsApp number before reviewing totals or downloading a report." },
  { paths: ["/dashboard/settings", "/settings", "/security"], title: "Account settings", text: "Review the settings available to your role. Open Security to manage two-step verification, connected sign-in methods and login activity." },
  { paths: ["/dashboard/billing"], title: "Plan and billing", text: "Review your plan, included number slots and payment history. Messaging billed directly by Meta is separate from your software plan." },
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
        <Popover.Content data-portal-appearance-overlay aria-label="Help for this page" align="end" sideOffset={8} collisionPadding={12} className="z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#dce6e1] bg-white p-4 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#17372a]">{topic.title}</h2>
            <Popover.Close aria-label="Close help" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#0b8560]">
              <X aria-hidden="true" className="h-4 w-4" />
            </Popover.Close>
          </div>
          <p className="text-sm leading-5 text-slate-700">{topic.text}</p>
          <Popover.Close asChild>
            <Link href={platformAppHref("/learn/search")} className="nx-workspace-button mt-3 min-h-10 w-full justify-between">
              <span className="inline-flex items-center gap-2"><BookOpen aria-hidden="true" className="size-4" /> Open Learn Hub</span>
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </Popover.Close>
          {canOpenSupport && (
            <Popover.Close asChild>
              <Link href={platformAppHref("/dashboard/support#support-guides-heading")} className="mt-3 inline-block text-sm font-semibold text-[#076248] underline underline-offset-2">
                Support guides and Ask Nexa Flow
              </Link>
            </Popover.Close>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
